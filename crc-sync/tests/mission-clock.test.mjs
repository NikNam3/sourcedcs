import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crcLog from '../src/log.js';

const { MissionClock, WALL_CLOCK, DEFAULT_STALE_MS } = await import('../src/mission-clock.js');
const { loadTheatersFile: loadTheaters } = await import('./helpers/reference-answers.mjs');

// A clock the test moves by hand.
function fakeClock(start) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

function rig() {
  const wall = fakeClock(Date.UTC(2026, 8, 29, 19, 0, 0));
  const mono = fakeClock(1000);
  const clock = new MissionClock({ monoNow: mono, wallNow: wall });
  const advance = (ms) => { wall.advance(ms); mono.advance(ms); };
  return { wall, mono, clock, advance };
}

const Z0240 = Date.UTC(2016, 5, 21, 2, 40, 0);
const ok = (state, zuluMs = Z0240, extra = {}) => ({
  state: 'OK', asOf: '2026-09-29T19:00:00.000Z',
  value: { zuluMs, localMs: zuluMs + 3 * 3600000, theater: 'Syria', state }, ...extra,
});

test('before any answer it is the wall clock', () => {
  const { clock, wall } = rig();
  assert.equal(clock.source, 'WALL');
  assert.equal(clock.now(), wall());
  assert.equal(clock.theater, null);
});

test('apply(null), no SOT configured: WALL, reason NOT_CONFIGURED', () => {
  const { clock, wall } = rig();
  clock.apply(null);
  assert.equal(clock.source, 'WALL');
  assert.equal(clock.reason, 'NOT_CONFIGURED');
  assert.equal(clock.now(), wall());
});

test('NONE: WALL with the answer\'s reason', () => {
  const { clock, wall } = rig();
  for (const reason of ['NO_DCS', 'NO_SAMPLE', 'UNKNOWN_THEATER', 'UNREACHABLE', 'NOT_CONFIGURED']) {
    clock.apply({ state: 'NONE', reason });
    assert.equal(clock.source, 'WALL');
    assert.equal(clock.reason, reason);
    assert.equal(clock.now(), wall());
  }
});

test('OK RUNNING: MISSION, now() is zuluMs plus the monotonic time since apply', () => {
  const { clock, advance } = rig();
  clock.apply(ok('RUNNING'));
  assert.equal(clock.source, 'MISSION');
  assert.equal(clock.reason, null);
  assert.equal(clock.theater, 'Syria');
  assert.equal(clock.now(), Z0240);
  advance(3200);
  assert.equal(clock.now(), Z0240 + 3200);
});

test('OK PAUSED: MISSION_HELD, now() is zuluMs and does not advance', () => {
  const { clock, advance } = rig();
  clock.apply(ok('PAUSED'));
  assert.equal(clock.source, 'MISSION_HELD');
  assert.equal(clock.reason, null);
  advance(9 * 60000);
  assert.equal(clock.now(), Z0240);
  clock.apply(ok('RUNNING', Z0240 + 1000)); // the unpause
  advance(2000);
  assert.equal(clock.source, 'MISSION');
  assert.equal(clock.now(), Z0240 + 3000);
});

test('old: true within staleMs of the last fresh answer changes nothing', () => {
  const { clock, advance } = rig();
  clock.apply(ok('RUNNING'));
  advance(DEFAULT_STALE_MS);
  clock.apply(ok('PAUSED', Z0240 - 99999, { old: true }));
  assert.equal(clock.source, 'MISSION');
  assert.equal(clock.reason, null);
  assert.equal(clock.now(), Z0240 + DEFAULT_STALE_MS, 'still runs on from the fresh answer');
});

test('old: true past staleMs: WALL, reason UNREACHABLE', () => {
  const { clock, wall, advance } = rig();
  clock.apply(ok('RUNNING'));
  advance(DEFAULT_STALE_MS + 1);
  clock.apply(ok('RUNNING', Z0240, { old: true }));
  assert.equal(clock.source, 'WALL');
  assert.equal(clock.reason, 'UNREACHABLE');
  assert.equal(clock.now(), wall());
  clock.apply(ok('RUNNING', Z0240 + 60000)); // the SOT is back
  assert.equal(clock.source, 'MISSION');
  assert.equal(clock.reason, null);
  assert.equal(clock.now(), Z0240 + 60000);
});

test('old: true with no fresh answer before it: WALL, reason UNREACHABLE', () => {
  const { clock } = rig();
  clock.apply(ok('RUNNING', Z0240, { old: true }));
  assert.equal(clock.source, 'WALL');
  assert.equal(clock.reason, 'UNREACHABLE');
});

test('RUNNING advances by monotonic time, not by asOf', () => {
  const { clock, wall, mono } = rig();
  clock.apply(ok('RUNNING', Z0240, { asOf: '2001-01-01T00:00:00.000Z' }));
  wall.advance(-3600000); // the host's wall clock steps back an hour
  mono.advance(5000);
  assert.equal(clock.now(), Z0240 + 5000);
});

test('NONE after an OK goes to WALL; the theater stays the last OK answer\'s', () => {
  const { clock, wall } = rig();
  clock.apply(ok('RUNNING'));
  clock.apply({ state: 'NONE', reason: 'NO_DCS' });
  assert.equal(clock.source, 'WALL');
  assert.equal(clock.now(), wall());
  assert.equal(clock.theater, 'Syria');
});

test('WALL_CLOCK is the fallback fixtures get, and it labels itself', () => {
  const before = Date.now();
  const t = WALL_CLOCK.now();
  assert.ok(t >= before && t <= Date.now());
  assert.equal(WALL_CLOCK.source, 'WALL');
});

// ── The shipped theater table ───────────────────────────────────────────

test('the shipped table covers every DCS theater, with Syria at Z+3 (decisions.md H11)', () => {
  const theaters = loadTheaters(path.join(import.meta.dirname, '../../refdata/theaters.json'));
  assert.equal(theaters.Syria.utcOffsetHours, 3);
  for (const [name, { utcOffsetHours }] of Object.entries(theaters)) {
    assert.ok(utcOffsetHours >= -12 && utcOffsetHours <= 14, `${name}: ${utcOffsetHours}`);
  }
  for (const name of ['Caucasus', 'Nevada', 'Normandy', 'PersianGulf', 'TheChannel', 'Syria', 'MarianaIslands',
    'MarianaIslandsWWII', 'Falklands', 'SinaiMap', 'Kola', 'Afghanistan', 'Iraq', 'GermanyCW']) {
    assert.ok(name in theaters, `${name} is missing`);
  }
});

test('loadTheaters keeps one object per theater and drops an entry without a numeric offset', (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'theaters-test-')), 'theaters.json');
  fs.writeFileSync(file, JSON.stringify({ theaters: { Syria: { utcOffsetHours: 3, futureField: 'kept' }, Broken: { utcOffsetHours: 'three' }, Bare: 3 } }));
  assert.deepEqual(loadTheaters(file), { Syria: { utcOffsetHours: 3, futureField: 'kept' } });
});

test('now() is whole milliseconds while RUNNING, though the monotonic clock has fractions', () => {
  let mono = 0.3;
  const clock = new MissionClock({ monoNow: () => mono, wallNow: () => 0 });
  clock.apply({ state: 'OK', value: { zuluMs: 1000, localMs: 1000, theater: 'Syria', state: 'RUNNING' }, asOf: new Date(0).toISOString() });
  mono = 1500.9;
  assert.ok(Number.isInteger(clock.now()));
});
