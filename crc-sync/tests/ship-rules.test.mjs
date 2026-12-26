// The rules between a ship's states, and time (carrier backend 1, Task 7): whole cycles driven by the clock alone, as the
// world feed drives them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, twoShips, cat, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { shipInputs } = require('../src/flight/ship/due.js');
const { newFlight } = require('../src/flight/record.js');

const MIN = 60_000;
const T = (h, m, s = 0) => (h * 60 + m) * MIN + s * 1000;
const hhmm = (ms) => `${Math.floor(ms / MIN / 60)}${String(Math.floor(ms / MIN) % 60).padStart(2, '0')}`;
const PRIFLY = 'CV_PRIFLY';
const plan = (k, kind, startAt, minutes, event) => k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind, startAt, ...(minutes ? { minutes } : {}), ...(event ? { event } : {}) });
const windows = (k) => k.fact(SHIP, 'airPlan').values.windows;
const states = (k) => windows(k).map(w => w.state);
const deck = (k) => [k.fact(SHIP, 'landingArea').state, ...[1, 2, 3, 4].map(n => k.fact(cat(n), 'catapult').state[0])].join(' ');
const launchAll = (k) => { for (const n of [1, 2, 3, 4]) assert.ok(k.as(PRIFLY, cat(n), 'catapult', 'launch').item); };
const area = (k, kind, args) => assert.ok(k.as(PRIFLY, SHIP, 'landingArea', kind, args).item, kind);

/** One pass of the clock: each due input against the world as the one before left it; every one must be taken. */
function tick(k) {
  for (let i = 0; i < 50; i++) {
    const [next] = shipInputs(k.world(), k.lookups, k.now());
    if (!next) return;
    const out = k.apply(next);
    assert.ok(out.item, `${next.fact} ${next.kind} was refused: ${JSON.stringify(out)}`);
  }
  assert.fail('the clock never comes to rest');
}
function runTo(k, t) {
  for (let now = k.now(); now <= t; now += 1000) { k.at(now); tick(k); }
}

test('a cycle: nobody touches the windows', () => {
  const k = shipKit({ now: T(13, 30) });
  plan(k, 'LAUNCH', T(14, 0), 15, 1); plan(k, 'RECOVERY', T(14, 20), 20, 1);
  runTo(k, T(13, 59)); assert.deepEqual(states(k), ['PLANNED', 'PLANNED']);
  runTo(k, T(14, 0)); assert.deepEqual(states(k), ['OPEN', 'LOCKED']);
  launchAll(k);
  runTo(k, T(14, 14, 59)); assert.equal(deck(k), 'CLOSED L L L L');
  runTo(k, T(14, 15)); assert.equal(deck(k), 'CLOSED S S S S');
  area(k, 'prepare');
  runTo(k, T(14, 20)); assert.deepEqual(states(k), ['DONE', 'OPEN']);
  area(k, 'ready');
  runTo(k, T(14, 40)); assert.deepEqual(states(k), ['DONE', 'DONE']);
  assert.equal(deck(k), 'CLOSED S S S S');
});

test('a landing area prepared during the launch secures 3 and 4, and the end of the launch leaves it alone', () => {
  const k = shipKit({ now: T(14, 0) });
  plan(k, 'LAUNCH', T(14, 0), 15); plan(k, 'RECOVERY', T(14, 20), 20);
  tick(k); launchAll(k);
  area(k, 'prepare'); assert.equal(deck(k), 'FOUL L L S S');
  runTo(k, T(14, 16)); assert.equal(deck(k), 'FOUL S S S S');
});

test('late: it keeps its length and pushes the next one back', () => {
  const k = shipKit({ now: T(13, 55), motion: 'TURNING' });
  plan(k, 'LAUNCH', T(14, 0), 15); plan(k, 'RECOVERY', T(14, 20), 20);
  runTo(k, T(14, 8)); assert.deepEqual(states(k), ['PLANNED', 'LOCKED']);
  k.setMotion('STEADY'); tick(k);
  assert.deepEqual(windows(k).map(w => [w.state, hhmm(w.openedAt ?? w.startAt)]), [['OPEN', '1408'], ['LOCKED', '1428']]);
  runTo(k, T(14, 22)); assert.equal(states(k)[0], 'OPEN');
  runTo(k, T(14, 23)); assert.equal(states(k)[0], 'DONE');
});

test('a jet on its way down keeps the window and the landing area', () => {
  const k = shipKit({ now: T(14, 0) });
  plan(k, 'RECOVERY', T(14, 0), 20); tick(k); area(k, 'prepare'); area(k, 'ready');
  const jet = (state, ship = SHIP) => {
    const f = newFlight({ id: 'f1', callsign: 'DAGGER1', rules: 'IFR', init: { surface: { airborne: true } } });
    k.setWorld({ ...k.world(), flights: { f1: { ...f, facts: { ...f.facts, recovery: { state, values: { ship }, version: 1 } } } } });
  };
  jet('GOING_AROUND');
  runTo(k, T(14, 25)); assert.deepEqual([states(k)[0], deck(k)], ['CLOSING', 'READY S S S S']);
  jet('COMMENCED'); tick(k); assert.equal(states(k)[0], 'CLOSING');
  jet('ABOARD'); tick(k); assert.deepEqual([states(k)[0], deck(k)], ['DONE', 'CLOSED S S S S']);
});

test('a jet on its way to another ship holds nothing here', () => {
  const k = shipKit({ now: T(14, 0), files: twoShips() });
  plan(k, 'RECOVERY', T(14, 0), 20); tick(k);
  const f = newFlight({ id: 'f1', callsign: 'DAGGER1', rules: 'IFR', init: { surface: { airborne: true } } });
  k.setWorld({ ...k.world(), flights: { f1: { ...f, facts: { ...f.facts, recovery: { state: 'COMMENCED', values: { ship: 'CVN71' }, version: 1 } } } } });
  runTo(k, T(14, 20)); assert.equal(states(k)[0], 'DONE');
});

test('motion not measured closes nothing; a turn closes everything; out of the wind limits closes nothing', () => {
  const k = shipKit({ now: T(14, 0) });
  plan(k, 'BOTH', T(14, 0), 30); tick(k);
  area(k, 'prepare'); area(k, 'ready');
  k.as(PRIFLY, cat(1), 'catapult', 'launch');
  for (const motion of [null, 'STEADYING']) { k.setMotion(motion); tick(k); assert.equal(deck(k), 'READY L S S S'); }
  k.setMotion('TURNING'); tick(k);
  assert.equal(deck(k), 'CLOSED S S S S');
  assert.deepEqual(states(k), ['OPEN'], 'the window goes on: she may come back in time');
});

test('the ship is lost: every window goes, the deck closes', () => {
  const k = shipKit({ now: T(14, 0) });
  plan(k, 'LAUNCH', T(14, 0), 15); plan(k, 'RECOVERY', T(14, 20), 20); tick(k); launchAll(k);
  k.setMotion('LOST'); tick(k);
  assert.deepEqual([...states(k), deck(k)], ['CANCELLED', 'CANCELLED', 'CLOSED S S S S']);
});

test('a cancelled recovery closes the landing area that was prepared for it', () => {
  const k = shipKit({ now: T(14, 5) });
  plan(k, 'RECOVERY', T(14, 20), 20); area(k, 'prepare'); tick(k);
  assert.equal(deck(k), 'FOUL S S S S');
  k.as('CV_BRIDGE', SHIP, 'airPlan', 'cancel', { window: 'W1' }); tick(k);
  assert.equal(deck(k), 'CLOSED S S S S');
});

test('a Delta ends with its recovery, not with a launch', () => {
  const k = shipKit({ now: T(14, 0) });
  plan(k, 'LAUNCH', T(14, 0), 15); plan(k, 'RECOVERY', T(14, 20), 20); tick(k);
  k.as('CV_MARSHAL', SHIP, 'delta', 'give', { minutes: 6 });
  runTo(k, T(14, 20)); assert.equal(k.fact(SHIP, 'delta').state, 'DELTA');
  runTo(k, T(14, 40)); assert.equal(k.fact(SHIP, 'delta').state, 'NONE');
});

test('a jump of five hours opens nothing that is over', () => {
  const k = shipKit({ now: T(13, 0) });
  plan(k, 'LAUNCH', T(14, 0), 15); plan(k, 'RECOVERY', T(14, 20), 20);
  k.at(T(18, 0)); tick(k);
  assert.deepEqual(windows(k).map(w => [w.state, w.openedAt]), [['CANCELLED', null], ['CANCELLED', null]]);
  assert.equal(deck(k), 'CLOSED S S S S');
});

test('two ships: each has her own clock work', () => {
  const k = shipKit({ now: T(14, 0), files: twoShips() });
  plan(k, 'LAUNCH', T(14, 0), 15);
  k.as('CV_BRIDGE_71', 'CVN71', 'airPlan', 'add', { kind: 'LAUNCH', startAt: T(14, 0), minutes: 15 });
  k.setMotion('TURNING', 'CVN71'); tick(k);
  assert.equal(states(k)[0], 'OPEN');
  assert.equal(k.fact('CVN71', 'airPlan').values.windows[0].state, 'PLANNED');
});
