import assert from 'node:assert/strict';
import { test } from 'node:test';

import { missionFingerprint } from '../src/sim/fingerprint.ts';
import { LOAD_LUA } from '../src/sim/load-lua.ts';
import { createMissionTracker, type MissionTracker } from '../src/sim/mission.ts';
import type { SimMission, StoredMission } from '../src/sim/mission-store.ts';

const WALL0 = Date.UTC(2026, 10, 29, 19, 0, 0);
const Z0 = Date.UTC(2016, 5, 21, 4, 40, 0);
const MIN = 60_000;
const FP_A = 'Syria:aaaa';
const FP_B = 'Syria:bbbb';

// A fake store, a fake commit and clocks the test moves by hand.
function rig(stored: StoredMission | null = null) {
  let wall = WALL0;
  let zulu: number | null = null;
  let ids = 0;
  const commits: SimMission[] = [];
  const wallStarts: string[] = [];
  const lastAts: number[] = [];
  const tracker: MissionTracker = createMissionTracker({
    store: {
      load: () => Promise.resolve(stored),
      saveLastAt: (ms) => {
        lastAts.push(ms);
        return Promise.resolve();
      },
    },
    commit: (m, startedWallAt) => {
      commits.push(m);
      wallStarts.push(startedWallAt);
      return Promise.resolve();
    },
    zuluNow: () => zulu,
    wallNow: () => wall,
    newId: () => `id-${String(++ids)}`,
  });
  return {
    tracker,
    commits,
    wallStarts,
    lastAts,
    advance(ms: number): void {
      wall += ms;
      if (zulu !== null) zulu += ms;
    },
    setZulu(ms: number | null): void {
      zulu = ms;
    },
  };
}

async function onMission(fp = FP_A) {
  const r = rig();
  await r.tracker.init();
  await r.tracker.noteLoad('Syria', fp);
  r.setZulu(Z0);
  await r.tracker.observeClock();
  r.commits.length = 0;
  return r;
}

test('the load Eval reads the three fingerprint fields and the weather', () => {
  assert.equal(
    LOAD_LUA,
    'return net.lua2json({ sortie = env.mission.sortie, date = env.mission.date, start_time = env.mission.start_time, ' +
      'weather = env.mission.weather })',
  );
});

test('the weather does not change the fingerprint', () => {
  const fields = { sortie: 'Op Dawn', date: { Day: 21, Month: 6, Year: 2016 }, start_time: 16800 };
  assert.equal(missionFingerprint('Syria', { ...fields, weather: { qnh: 760 } }), missionFingerprint('Syria', fields));
});

test('the fingerprint is null without fields, and stable over theater and fields', () => {
  assert.equal(missionFingerprint('Syria', null), null);
  const fields = { sortie: 'Op Dawn', date: { Day: 21, Month: 6, Year: 2016 }, start_time: 16800 };
  const fp = missionFingerprint('Syria', fields);
  assert.match(fp ?? '', /^Syria:[0-9a-f]+$/);
  assert.equal(missionFingerprint('Syria', { ...fields }), fp);
  assert.notEqual(missionFingerprint('Caucasus', fields), fp);
  assert.notEqual(missionFingerprint('Syria', { ...fields, start_time: 16801 }), fp);
  assert.equal(missionFingerprint('Syria', {}), missionFingerprint('Syria', { sortie: null }));
});

test('first load commits FIRST, reset NO', async () => {
  const r = rig();
  await r.tracker.init();
  assert.equal(r.tracker.current(), null);
  assert.equal(r.tracker.startedWallAt(), null);
  await r.tracker.noteLoad('Syria', FP_A);
  assert.deepEqual(r.commits, [
    {
      id: 'id-1',
      seq: 1,
      reason: 'FIRST',
      theater: 'Syria',
      fingerprint: FP_A,
      startedZuluMs: null,
      reset: 'NO',
    },
  ]);
  assert.equal(r.tracker.startedWallAt(), new Date(WALL0).toISOString());
  assert.deepEqual(r.wallStarts, [new Date(WALL0).toISOString()]);
});

test('a restart onto the same mission commits nothing', async () => {
  const mission: SimMission = {
    id: 'stored',
    seq: 4,
    reason: 'MISSION_CHANGED',
    theater: 'Syria',
    fingerprint: FP_A,
    startedZuluMs: Z0,
    reset: 'YES',
  };
  const r = rig({ mission, lastAtZuluMs: Z0 + 30 * MIN, startedWallAt: new Date(WALL0 - 3_600_000).toISOString() });
  await r.tracker.init();
  assert.deepEqual(r.tracker.current(), mission);
  await r.tracker.noteLoad('Syria', FP_A);
  await r.tracker.noteLoad('Syria', null);
  r.setZulu(Z0 + 31 * MIN);
  await r.tracker.observeClock();
  assert.deepEqual(r.commits, []);
});

test('a different fingerprint rolls MISSION_CHANGED, reset YES', async () => {
  const r = await onMission();
  await r.tracker.noteLoad('Syria', FP_B);
  assert.equal(r.commits.length, 1);
  assert.deepEqual(
    { ...r.commits[0], id: undefined },
    {
      id: undefined,
      seq: 2,
      reason: 'MISSION_CHANGED',
      theater: 'Syria',
      fingerprint: FP_B,
      startedZuluMs: Z0,
      reset: 'YES',
    },
  );
  assert.notEqual(r.commits[0]?.id, 'id-1');
});

test('mission_start then the same fingerprint is PENDING, then YES on a 61 s step back', async () => {
  const r = await onMission();
  r.advance(20 * MIN);
  await r.tracker.observeClock();
  r.tracker.noteMissionStart();
  r.setZulu(null);
  await r.tracker.noteLoad('Syria', FP_A);
  const started = r.commits[0];
  assert.equal(started?.reason, 'MISSION_START');
  assert.equal(started.reset, 'PENDING');
  assert.equal(started.seq, 2);
  r.setZulu(Z0 + 20 * MIN - 61_000);
  await r.tracker.observeClock();
  const confirmed = r.commits.at(-1);
  assert.deepEqual(confirmed, { ...started, startedZuluMs: Z0 + 20 * MIN - 61_000, reset: 'YES' });
  assert.equal(r.commits.length, 2);
});

test('mission_start with a different known fingerprint resets YES at once', async () => {
  const r = await onMission();
  r.tracker.noteMissionStart();
  await r.tracker.noteLoad('Syria', FP_B);
  assert.equal(r.commits[0]?.reason, 'MISSION_START');
  assert.equal(r.commits[0].reset, 'YES');
});

test('PENDING becomes NO after 10 min', async () => {
  const r = await onMission();
  r.advance(20 * MIN);
  await r.tracker.observeClock();
  r.tracker.noteMissionStart();
  await r.tracker.noteLoad('Syria', FP_A);
  r.advance(30_000);
  await r.tracker.observeClock();
  assert.equal(r.tracker.current()?.reset, 'PENDING');
  r.advance(10 * MIN);
  await r.tracker.observeClock();
  assert.equal(r.tracker.current()?.reset, 'NO');
  assert.equal(r.commits.at(-1)?.id, r.commits[0]?.id);
  assert.equal(r.commits.length, 2);
});

test('a 12 s step back after a pause rolls nothing', async () => {
  const r = await onMission();
  r.advance(5 * MIN);
  await r.tracker.observeClock();
  r.setZulu(Z0 + 5 * MIN - 12_000);
  await r.tracker.observeClock();
  assert.deepEqual(r.commits, []);
  assert.equal(r.tracker.current()?.seq, 1);
});

test('a 6 min step back rolls CLOCK_STEP_BACK', async () => {
  const r = await onMission();
  r.advance(30 * MIN);
  await r.tracker.observeClock();
  r.setZulu(Z0 + 24 * MIN);
  await r.tracker.observeClock();
  assert.equal(r.commits.length, 1);
  const m = r.commits[0];
  assert.equal(m?.reason, 'CLOCK_STEP_BACK');
  assert.equal(m.reset, 'YES');
  assert.equal(m.seq, 2);
  assert.equal(m.fingerprint, FP_A);
  assert.equal(m.startedZuluMs, Z0 + 24 * MIN);
  assert.equal(r.lastAts.at(-1), Z0 + 24 * MIN);
});

test('a load 1 min after a step-back roll adopts its id', async () => {
  const r = await onMission();
  r.advance(30 * MIN);
  await r.tracker.observeClock();
  r.setZulu(Z0);
  await r.tracker.observeClock();
  const rolled = r.commits[0];
  assert.equal(rolled?.reason, 'CLOCK_STEP_BACK');
  r.advance(MIN);
  await r.tracker.noteLoad('Caucasus', 'Caucasus:cccc');
  assert.deepEqual(r.commits.at(-1), { ...rolled, theater: 'Caucasus', fingerprint: 'Caucasus:cccc' });
  // Past the 2 min window, another fingerprint is a new mission.
  r.advance(2 * MIN);
  await r.tracker.noteLoad('Syria', FP_B);
  assert.equal(r.commits.at(-1)?.reason, 'MISSION_CHANGED');
});

test('the high-water mark is saved at most once a mission minute, with no commit', async () => {
  const r = await onMission();
  assert.deepEqual(r.lastAts, [Z0]);
  r.advance(30_000);
  await r.tracker.observeClock();
  r.advance(31_000);
  await r.tracker.observeClock();
  assert.deepEqual(r.lastAts, [Z0, Z0 + 61_000]);
  assert.deepEqual(r.commits, []);
});

test('a failed commit leaves the tracker where it was, and readers never see it', async () => {
  let fail = true;
  const seenDuringCommit: (SimMission | null)[] = [];
  const tracker: MissionTracker = createMissionTracker({
    store: { load: () => Promise.resolve(null), saveLastAt: () => Promise.resolve() },
    commit: () => {
      seenDuringCommit.push(tracker.current());
      return fail ? Promise.reject(new Error('db down')) : Promise.resolve();
    },
    zuluNow: () => null,
    wallNow: () => WALL0,
    newId: () => 'x',
  });
  await tracker.init();
  await assert.rejects(tracker.noteLoad('Syria', FP_A), /db down/);
  assert.equal(tracker.current(), null);
  assert.equal(tracker.startedWallAt(), null);
  fail = false;
  await tracker.noteLoad('Syria', FP_A);
  assert.equal(tracker.current()?.reason, 'FIRST');
  assert.deepEqual(seenDuringCommit, [null, null]);
});

test('until init succeeds nothing commits; a retried init keeps the stored mission', async () => {
  const mission: SimMission = {
    id: 'stored',
    seq: 3,
    reason: 'MISSION_CHANGED',
    theater: 'Syria',
    fingerprint: FP_A,
    startedZuluMs: Z0,
    reset: 'YES',
  };
  let reachable = false;
  const commits: SimMission[] = [];
  const lastAts: number[] = [];
  const tracker = createMissionTracker({
    store: {
      load: () =>
        reachable
          ? Promise.resolve({ mission, lastAtZuluMs: Z0, startedWallAt: new Date(WALL0).toISOString() })
          : Promise.reject(new Error('db unreachable')),
      saveLastAt: (ms) => {
        lastAts.push(ms);
        return Promise.resolve();
      },
    },
    commit: (m) => {
      commits.push(m);
      return Promise.resolve();
    },
    zuluNow: () => Z0 + 10 * MIN,
    wallNow: () => WALL0,
    newId: () => 'new',
  });
  await assert.rejects(tracker.init(), /db unreachable/);
  tracker.noteMissionStart();
  await tracker.noteLoad('Syria', FP_A);
  await tracker.observeClock();
  assert.deepEqual(commits, []);
  assert.deepEqual(lastAts, []);
  assert.equal(tracker.current(), null);
  reachable = true;
  await tracker.init();
  assert.deepEqual(tracker.current(), mission);
  // The mission_start sent before init was dropped: the same fingerprint is the same mission.
  await tracker.noteLoad('Syria', FP_A);
  assert.deepEqual(commits, []);
});
