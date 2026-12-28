// A ship's air plan, Case and Delta (carrier backend 1, Task 5; state page machines W, K, L), through the engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { shipKit, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const airPlan = require('../src/flight/facts/place/air-plan.js');
const flyingCase = require('../src/flight/facts/place/flying-case.js');

const MIN = 60_000;
const T = (h, m) => (h * 60 + m) * MIN;
const hhmm = (ms) => `${Math.floor(ms / MIN / 60)}${String(Math.floor(ms / MIN) % 60).padStart(2, '0')}`;
const show = (k) => k.fact(SHIP, 'airPlan').values.windows.map(w => `${w.id} ${w.kind} ${hhmm(w.startAt)} ${w.minutes} ${w.state}`);
const plan = (k, kind, startAt, more = {}) => k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind, ...(startAt === null ? {} : { startAt }), ...more });
const bridge = (k, kind, args) => k.as('CV_BRIDGE', SHIP, 'airPlan', kind, args);
const world = (k, kind, window) => k.event(SHIP, 'airPlan', kind, { window });

test('windows are added, in time order, with the usual lengths', () => {
  const k = shipKit({ now: T(13, 0) });
  plan(k, 'RECOVERY', T(15, 0));
  plan(k, 'LAUNCH', T(14, 0), { event: 1 });
  plan(k, 'BOTH', null, { minutes: 25 });
  assert.deepEqual(show(k), ['W3 BOTH 1300 25 PLANNED', 'W2 LAUNCH 1400 15 PLANNED', 'W1 RECOVERY 1500 20 PLANNED']);
});

test('as soon as possible is kept with the window until it is given a start', () => {
  const k = shipKit({ now: T(13, 0) }), marks = () => k.fact(SHIP, 'airPlan').values.windows.map(w => w.asap);
  plan(k, 'LAUNCH', null);
  plan(k, 'RECOVERY', T(15, 0));
  assert.deepEqual(marks(), [true, undefined]);
  bridge(k, 'change', { window: 'W1', minutes: 20 });
  assert.deepEqual(marks(), [true, undefined]);
  const { check } = airPlan.persist, stored = k.fact(SHIP, 'airPlan');
  assert.equal(check(stored), null);
  assert.match(check({ ...stored, values: { ...stored.values, windows: stored.values.windows.map(w => ({ ...w, asap: false })) } }), /asap/);
  bridge(k, 'change', { window: 'W1', startAt: T(13, 30) });
  assert.deepEqual(marks(), [undefined, undefined]);
});

test('who may: BRIDGE plans, PRIFLY only closes', () => {
  const k = shipKit({ now: T(13, 0) });
  assert.equal(k.as('CV_PRIFLY', SHIP, 'airPlan', 'add', { kind: 'LAUNCH' }).refusal, 'NOT_WRITER');
  plan(k, 'LAUNCH', null);
  assert.equal(k.as('CV_MARSHAL', SHIP, 'airPlan', 'close', { window: 'W1' }).refusal, 'NOT_WRITER');
  world(k, 'open', 'W1');
  assert.ok(k.as('CV_PRIFLY', SHIP, 'airPlan', 'close', { window: 'W1' }).item);
  assert.deepEqual(show(k), ['W1 LAUNCH 1300 15 DONE']);
  assert.equal(k.as('CV_BRIDGE', SHIP, 'airPlan', 'open', { window: 'W1' }).refusal, 'NOT_WRITER', 'a window is opened by the clock only');
});

test('bad entries', () => {
  const k = shipKit({ now: T(13, 0) });
  for (const args of [{}, { kind: 'PARTY' }, { kind: 'LAUNCH', minutes: 4 }, { kind: 'LAUNCH', minutes: 121 }, { kind: 'LAUNCH', startAt: 'soon' }, { kind: 'LAUNCH', event: 0 }, { kind: 'LAUNCH', course: 90 }]) {
    assert.equal(bridge(k, 'add', args).refusal, 'BAD_ARGS', JSON.stringify(args));
  }
  assert.equal(bridge(k, 'cancel', { window: 'W9' }).refusal, 'BAD_ARGS');
  plan(k, 'LAUNCH', T(14, 0));
  assert.equal(bridge(k, 'change', { window: 'W1' }).refusal, 'BAD_ARGS');
});

test('W3, W4: a recovery locks; moved far away it is only planned again', () => {
  const k = shipKit({ now: T(13, 40) });
  plan(k, 'RECOVERY', T(14, 0)); plan(k, 'LAUNCH', T(15, 0));
  assert.equal(world(k, 'lock', 'W2').refusal, 'BAD_TRANSITION', 'a launch never locks');
  world(k, 'lock', 'W1');
  bridge(k, 'change', { window: 'W1', minutes: 30 });
  assert.equal(show(k)[0], 'W1 RECOVERY 1400 30 LOCKED');
  bridge(k, 'change', { window: 'W1', startAt: T(14, 20) });
  assert.equal(show(k)[0], 'W1 RECOVERY 1420 30 PLANNED');
});

test('W5 to W10: open, only its minutes change, closing, done; then nothing', () => {
  const k = shipKit({ now: T(14, 0) });
  plan(k, 'RECOVERY', null); plan(k, 'LAUNCH', T(14, 30));
  world(k, 'open', 'W1');
  assert.equal(world(k, 'open', 'W2').refusal, 'BAD_TRANSITION', 'one at a time');
  assert.equal(bridge(k, 'change', { window: 'W1', startAt: T(15, 0) }).refusal, 'BAD_ARGS');
  assert.equal(bridge(k, 'cancel', { window: 'W1' }).refusal, 'BAD_TRANSITION');
  bridge(k, 'change', { window: 'W1', minutes: 40 });
  assert.deepEqual(show(k), ['W1 RECOVERY 1400 40 OPEN', 'W2 LAUNCH 1445 15 PLANNED']);
  world(k, 'finish', 'W1');
  assert.equal(bridge(k, 'change', { window: 'W1', minutes: 50 }).refusal, 'BAD_TRANSITION');
  world(k, 'done', 'W1');
  assert.equal(bridge(k, 'change', { window: 'W1', minutes: 50 }).refusal, 'WINDOW_OVER');
  assert.ok(bridge(k, 'cancel', { window: 'W2' }).item);
  assert.equal(world(k, 'open', 'W2').refusal, 'WINDOW_OVER');
});

test('an open window made longer into a locked one has no room', () => {
  const k = shipKit({ now: T(14, 0) });
  plan(k, 'LAUNCH', null); plan(k, 'RECOVERY', T(14, 20));
  world(k, 'open', 'W1'); world(k, 'lock', 'W2');
  assert.equal(bridge(k, 'change', { window: 'W1', minutes: 20 }).refusal, 'WINDOW_NO_ROOM');
});

test('only the last six that are over are kept, and a number is never used twice', () => {
  const k = shipKit({ now: T(13, 0) });
  for (let i = 1; i <= 8; i++) { plan(k, 'LAUNCH', T(14, 0)); bridge(k, 'cancel', { window: `W${i}` }); }
  assert.deepEqual(show(k).map(s => s.slice(0, 2)), ['W3', 'W4', 'W5', 'W6', 'W7', 'W8']);
  plan(k, 'LAUNCH', T(14, 0));
  assert.match(show(k).at(-1), /^W9 .*PLANNED$/);
});

test('a stored plan the machine could not have made is refused', () => {
  const w = { id: 'W1', kind: 'LAUNCH', event: null, startAt: T(14, 0), minutes: 15, openedAt: null, state: 'PLANNED', tankers: 0 };
  const check = (windows, next = 3) => airPlan.persist.check({ state: 'IN_FORCE', values: { next, windows } });
  assert.equal(check([w]), null);
  assert.match(check([w], 1), /window id W1/);
  assert.match(check([w, { ...w, id: 'W2', startAt: T(14, 10) }]), /overlap/);
  assert.match(check([w, w]), /twice/);
  assert.match(check([{ ...w, state: 'LATE' }]), /LATE/);
  assert.match(check([{ ...w, state: 'OPEN' }]), /never opened/);
  assert.match(check([{ ...w, course: 90 }]), /carries exactly/);
  assert.match(check([{ ...w, tankers: 1 }]), /tankers/, 'nobody lands in it');
});

const K = 'CV NATOPS 4.2, 6.2 to 6.4';
test('the Case: Case III launches only into a Case III recovery', (t) => factTable(t, flyingCase, [
  [K, ['CASE_1', { launch: 1 }], 'recovery', { case: 3 }, ['CASE_3', { launch: 1 }]],
  [K, ['CASE_3', { launch: 1 }], 'launch', { case: 3 }, ['CASE_3', { launch: 3 }]],
  [K, ['CASE_2', { launch: 1 }], 'launch', { case: 3 }, 'CASES_DO_NOT_MATCH'],
  [K, ['CASE_3', { launch: 3 }], 'recovery', { case: 2 }, 'CASES_DO_NOT_MATCH'],
  [K, ['CASE_3', { launch: 2 }], 'recovery', { case: 2 }, ['CASE_2', { launch: 2 }]],
  [K, ['CASE_1', { launch: 1 }], 'recovery', { case: 4 }, 'BAD_ARGS'],
  [K, ['CASE_1', { launch: 1 }], 'recovery', {}, 'BAD_ARGS'],
]));

test('the Delta: even, four or more, only longer; the Air Boss only in Case I', () => {
  const k = shipKit();
  const give = (hat, minutes) => k.as(hat, SHIP, 'delta', 'give', { minutes });
  for (const n of [2, 5, 62, '6']) assert.equal(give('CV_MARSHAL', n).refusal, 'BAD_ARGS', String(n));
  assert.ok(give('CV_PRIFLY', 4).item);
  assert.equal(give('CV_MARSHAL', 4).refusal, 'BAD_TRANSITION');
  k.as('CV_PRIFLY', SHIP, 'flyingCase', 'recovery', { case: 3 });
  assert.equal(give('CV_PRIFLY', 8).refusal, 'NOT_WRITER');
  assert.ok(give('CV_MARSHAL', 8).item);
  assert.equal(give('CV_APP_A', 10).refusal, 'NOT_WRITER');
  k.event(SHIP, 'delta', 'clear');
  assert.deepEqual(k.fact(SHIP, 'delta').values, { minutes: null });
});

test('a window without a number gets one: a recovery the first launch\'s that nobody brings back yet, else the next event', () => {
  const k = shipKit({ now: T(13, 0) });
  plan(k, 'LAUNCH', T(13, 10));
  plan(k, 'LAUNCH', T(14, 40));
  plan(k, 'RECOVERY', T(15, 0));
  plan(k, 'RECOVERY', T(16, 30));
  plan(k, 'RECOVERY', null);
  assert.deepEqual(k.fact(SHIP, 'airPlan').values.windows.map(w => `${w.kind[0]}${w.event}`).sort(), ['L1', 'L2', 'R1', 'R2', 'R3']);
});
