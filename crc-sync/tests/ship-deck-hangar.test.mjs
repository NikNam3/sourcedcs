/* The hangar below a flight deck (flight/ship/deck/hangar.js; ADR 0229). Pure. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { hangarInputs, isLiftDone } = require('../src/flight/ship/deck/hangar.js');
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const G = require('../src/flight/ship/deck/geometry.js');

const place = (i) => { const [f, r, h] = plan.hangar.places[i]; return { f, r, h }; };
const jet = (change) => ({ type: 'FA18', state: 'HANGAR', at: null, to: null, lift: null, isBelow: false, since: null, way: null, ...change });
const deckOf = (jets, no = '2', state = 'AT_HANGAR') => ({ plan, jets, units: [], towed: {}, lifts: Object.fromEntries(Object.keys(plan.elevators).map(n => [n, { state: n === no ? state : 'AT_DECK', since: 0 }])) });
const liftAt = (no) => G.placeAt(plan, plan.elevators[no].places[0]);

test('one that has no place gets one nobody has; a player\'s keeps its own', () => {
  const jets = { 100: jet({ at: place(0) }), 101: jet({ state: 'OUT', at: place(1) }), 102: jet() };
  assert.deepEqual(hangarInputs(deckOf(jets), 0), [['stow', { side: '102', at: place(2) }]]);
});

test('with the elevator down it rolls onto its middle, or off to a free place, from every elevator past fourteen others', () => {
  const full = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [100 + i, jet({ at: place(i) })]));
  for (const no of Object.keys(plan.elevators)) {
    const [[up, on]] = hangarInputs(deckOf({ ...full, 105: jet({ at: place(5), lift: no }) }, no), 0);
    assert.deepEqual([up, on.side, on.to], ['roll', '105', liftAt(no)]);
    const [[down, off]] = hangarInputs(deckOf({ ...full, 200: jet({ at: liftAt(no), lift: no, isBelow: true }) }, no), 0);
    assert.deepEqual([down, off.side, off.to], ['roll', '200', place(14)]);
    for (const { way, side } of [on, off]) {
      assert.ok(way, `elevator ${no}`);
      const others = Object.entries(full).filter(([s]) => s !== side).map(([, j]) => j.at);
      for (const p of way.flat()) assert.ok(others.every(q => G.gap(p, q) > 7), `elevator ${no}: ${JSON.stringify(p)}`);
    }
  }
});

test('nobody rolls before the elevator is down; one at a time; the elevator waits for all of them', () => {
  const its = { at: place(0), lift: '2' };
  assert.deepEqual(hangarInputs(deckOf({ 100: jet(its) }, '2', 'GOING_DOWN'), 0), []);
  const way = [[place(0), liftAt('2')]], both = deckOf({ 100: jet({ ...its, to: liftAt('2'), since: 0, way }), 101: jet({ at: place(1), lift: '2' }) });
  assert.deepEqual(hangarInputs(both, 1000), []);
  assert.deepEqual(hangarInputs(both, 600_000), [['rolled', { side: '100' }]]);
  assert.deepEqual(hangarInputs({ ...both, towed: { 100: { isThere: false } } }, 600_000), [], 'what DCS says counts');
  assert.deepEqual([isLiftDone(both, '2'), isLiftDone(both, '1')], [false, true]);
});
