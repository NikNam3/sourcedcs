import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crcLog from '../src/log.js';

// Which mission are we in (docs/adr/0086, 0108). The SOT decides (its `sim.mission`); the session follows its answers.

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-session-'));
const { MissionSession, missionFingerprint } = await import('../src/mission-session.js');

const T0 = Date.UTC(2016, 5, 21, 2, 40, 0); // mission Zulu
const WALL0 = Date.UTC(2026, 8, 30, 19, 0, 0);

let n = 0;
const freshPath = () => path.join(tmpDir, `s-${++n}.json`);

function quiet(fn) {
  const cap = crcLog.capture();
  try { return fn(); } finally { cap.stop(); }
}

/** An OK answer of the SOT's sim.mission. */
function ok(id, { reason = 'MISSION_CHANGED', theater = 'Syria', fingerprint = `fp-${id}`, startedZuluMs = T0, reset = 'NO', seq = 1, old } = {}) {
  const known = { state: 'OK', asOf: '2026-09-30T19:00:00Z', value: { id, seq, reason, theater, fingerprint, startedZuluMs, reset } };
  if (old) known.old = true;
  return known;
}
const NONE = { state: 'NONE', reason: 'NO_MISSION' };

function build(p = freshPath()) {
  const s = quiet(() => new MissionSession({ path: p, env: {}, wallNow: () => WALL0 }));
  const events = [];
  s.onNewSession((session, previous) => events.push(['new', session.seq, previous.seq]));
  s.onMissionReset((session) => events.push(['reset', session.seq]));
  s.onSettled((session) => events.push(['settled', session.seq]));
  const apply = (known) => quiet(() => s.apply(known));
  return { s, events, p, apply };
}

test('the fingerprint is stable for the same mission and differs for another', () => {
  const SYRIA = { theatre: 'Syria', waypoints: [{ name: 'INCIRLIK' }], drawings: [{ name: 'MOA 1' }] };
  assert.equal(missionFingerprint(SYRIA), missionFingerprint(structuredClone(SYRIA)));
  assert.notEqual(missionFingerprint(SYRIA), missionFingerprint({ ...SYRIA, drawings: [] }));
  assert.equal(missionFingerprint(null), null);
});

test('a version-1 file keeps its seq and adopts the first answer', () => {
  const p = freshPath();
  fs.writeFileSync(p, JSON.stringify({ version: 1, seq: 7, reason: 'MISSION_START', fingerprint: 'Syria:ab12', theatre: 'Syria', startedAt: T0, startedWallAt: WALL0 - 1000, lastAt: T0 + 5000 }));
  const { s, events, apply } = build(p);
  assert.equal(s.currentSeq(), 7);
  apply(ok('m-1', { reason: 'MISSION_START', fingerprint: 'other', reset: 'YES', startedZuluMs: T0 + 1 }));
  assert.equal(s.currentSeq(), 7, 'no roll');
  assert.deepEqual(events, [['settled', 7]], 'no new session, no reset');
  assert.deepEqual(s.current(), { seq: 7, fingerprint: 'other', theatre: 'Syria', reason: 'MISSION_START', startedAt: T0 + 1, startedWallAt: WALL0 - 1000 });
  const saved = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.deepEqual(saved, {
    version: 2, seq: 7, sotMissionId: 'm-1', resetApplied: true, reason: 'MISSION_START', theatre: 'Syria',
    fingerprint: 'other', startedAt: T0 + 1, startedWallAt: WALL0 - 1000,
  });
  apply(ok('m-1', { reason: 'MISSION_START', fingerprint: 'other', reset: 'YES' }));
  assert.deepEqual(events, [['settled', 7], ['settled', 7]], 'the same id again changes nothing');
});

test('a first boot with no file is session 1 and adopts the first answer', () => {
  const { s, events, apply } = build();
  assert.equal(s.currentSeq(), 1);
  apply(ok('m-1', { reason: 'FIRST', theater: 'Caucasus' }));
  assert.equal(s.currentSeq(), 1);
  assert.equal(s.current().theatre, 'Caucasus');
  assert.deepEqual(events, [['settled', 1]]);
});

test('a new id rolls and resets when YES', () => {
  const { s, events, apply } = build();
  apply(ok('m-1', { reason: 'FIRST' }));
  apply(ok('m-2', { reason: 'MISSION_CHANGED', theater: 'Caucasus', fingerprint: 'fp-c', startedZuluMs: T0 + 9, reset: 'YES' }));
  assert.equal(s.currentSeq(), 2);
  assert.deepEqual(s.current(), { seq: 2, fingerprint: 'fp-c', theatre: 'Caucasus', reason: 'MISSION_CHANGED', startedAt: T0 + 9, startedWallAt: WALL0 });
  assert.deepEqual(events, [['settled', 1], ['new', 2, 1], ['reset', 2], ['settled', 2]]);
  apply(ok('m-3', { reason: 'CLOCK_STEP_BACK', reset: 'NO' }));
  assert.equal(s.currentSeq(), 3);
  assert.deepEqual(events.slice(4), [['new', 3, 2], ['settled', 3]], 'NO rolls without a reset');
});

test('PENDING then YES on the same id resets once, also across a restart', () => {
  const p = freshPath();
  const a = build(p);
  a.apply(ok('m-1', { reason: 'FIRST' }));
  a.apply(ok('m-2', { reason: 'MISSION_START', reset: 'PENDING' }));
  assert.deepEqual(a.events, [['settled', 1], ['new', 2, 1], ['settled', 2]], 'PENDING: no reset yet');
  a.apply(ok('m-2', { reason: 'MISSION_START', reset: 'YES' }));
  a.apply(ok('m-2', { reason: 'MISSION_START', reset: 'YES' }));
  assert.deepEqual(a.events.slice(3), [['reset', 2], ['settled', 2], ['settled', 2]], 'one reset');

  // Restart between PENDING and YES: the reset comes once, after the restart.
  const q = freshPath();
  const b = build(q);
  b.apply(ok('m-1', { reason: 'FIRST' }));
  b.apply(ok('m-2', { reason: 'MISSION_START', reset: 'PENDING' }));
  const b2 = build(q);
  assert.equal(b2.s.currentSeq(), 2);
  b2.apply(ok('m-2', { reason: 'MISSION_START', reset: 'YES' }));
  b2.apply(ok('m-2', { reason: 'MISSION_START', reset: 'YES' }));
  assert.deepEqual(b2.events, [['reset', 2], ['settled', 2], ['settled', 2]]);
  // And a restart after the reset does not repeat it.
  const b3 = build(q);
  b3.apply(ok('m-2', { reason: 'MISSION_START', reset: 'YES' }));
  assert.deepEqual(b3.events, [['settled', 2]]);
});

test('old answers and NONE change nothing', () => {
  const { s, events, apply } = build();
  apply(NONE);
  apply(ok('m-0', { old: true }));
  assert.deepEqual(events, [], 'nothing settles before a fresh OK');
  apply(ok('m-1', { reason: 'FIRST' }));
  // The SOT is unreachable for minutes while DCS restarts: get() keeps answering the last OK, marked old.
  for (let i = 0; i < 20; i++) apply(ok('m-1', { reason: 'FIRST', old: true }));
  apply(NONE);
  assert.deepEqual(events, [['settled', 1]]);
  // Back: one answer with the new id is exactly one roll.
  apply(ok('m-2', { reason: 'MISSION_START', reset: 'YES' }));
  apply(ok('m-2', { reason: 'MISSION_START', reset: 'YES' }));
  assert.equal(s.currentSeq(), 2);
  assert.deepEqual(events, [['settled', 1], ['new', 2, 1], ['reset', 2], ['settled', 2], ['settled', 2]]);
  apply(null);
  assert.equal(s.currentSeq(), 2, 'null (no SOT) is nothing too');
});

test('FIRST with the same fingerprint adopts, FIRST with another rolls without a reset', () => {
  const { s, events, apply } = build();
  apply(ok('m-1', { reason: 'MISSION_CHANGED', fingerprint: 'Syria:aa' }));
  // The SOT lost its database mid-mission: FIRST with a new id, the same mission.
  apply(ok('m-9', { reason: 'FIRST', fingerprint: 'Syria:aa' }));
  assert.equal(s.currentSeq(), 1);
  assert.deepEqual(events, [['settled', 1], ['settled', 1]]);
  apply(ok('m-9', { reason: 'FIRST', fingerprint: 'Syria:aa' }));
  assert.equal(s.currentSeq(), 1, 'the new id was adopted');
  // FIRST with another mission: a roll, and FIRST never says YES.
  apply(ok('m-10', { reason: 'FIRST', fingerprint: 'Syria:bb' }));
  assert.equal(s.currentSeq(), 2);
  assert.equal(s.current().reason, 'FIRST');
  assert.deepEqual(events.slice(3), [['new', 2, 1], ['settled', 2]]);
});

test('an unreadable file is moved aside and a new session starts', () => {
  const p = freshPath();
  fs.writeFileSync(p, '{nope');
  const { s } = build(p);
  assert.equal(s.currentSeq(), 1);
  assert.ok(fs.readdirSync(tmpDir).some(f => f.startsWith(path.basename(p) + '.corrupt-')));
});

test('listeners: unsubscribe, and a failing listener does not stop the others', () => {
  const s = new MissionSession({ path: null, env: {}, wallNow: () => WALL0 });
  const heard = [];
  const off = s.onNewSession(() => heard.push('a'));
  s.onNewSession(() => { throw new Error('boom'); });
  s.onNewSession(() => heard.push('c'));
  quiet(() => s.apply(ok('m-1')));
  quiet(() => s.apply(ok('m-2')));
  off();
  quiet(() => s.apply(ok('m-3')));
  assert.deepEqual(heard, ['a', 'c', 'c']);
});
