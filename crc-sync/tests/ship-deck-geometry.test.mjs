/* The flight deck's geometry (src/ship/deck/geometry.js) on the plan NIMITZ. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const g = require('../src/flight/ship/deck/geometry.js');
const { isInCatapultArea, isLaunchArea, clearCatapults } = require('../src/flight/ship/deck/catapult-area.js');
const { TYPES } = require('../src/flight/ship/deck/types.js');
const at = ([f, r, h]) => ({ f, r, h });

test('every place is on deck, no two of one setting are in each other\'s way, and all are allowed for it', () => {
  for (const name of Object.keys(plan.places)) assert.ok(g.isOnDeck(plan, g.placeAt(plan, name)), name);
  for (const [setFor, names] of Object.entries(plan.order)) {
    for (const [i, a] of names.entries()) {
      const p = g.placeAt(plan, a);
      assert.ok(g.isAllowed(plan, setFor, p) || ['P1', 'P2'].includes(a), `${setFor} ${a}`); // behind catapult 4: the guide keeps it clear for a launch there
      for (const b of names.slice(i + 1)) assert.ok(g.gap(p, g.placeAt(plan, b)) >= 9.5, `${setFor} ${a} ${b}`);
      for (const no of plan.keep[setFor]) assert.ok(g.gap(p, g.placeAt(plan, String(no))) >= 9.5, `${setFor} ${a} spot ${no}`);
    }
  }
});

test('set for a recovery nobody stands in the landing area; for a launch the bow catapults are free; for both, both', () => {
  for (const a of [...plan.order.RECOVERY.filter(n => !['7', '8'].includes(n)), ...plan.order.BOTH, ...plan.landing.keys()]) {
    const p = typeof a === 'number' ? { f: plan.landing[a][0], r: plan.landing[a][1], h: plan.landing[a][2] } : g.placeAt(plan, a);
    assert.equal(g.isInLandingArea(plan, p), false, String(a));
  }
});

test('no place where a jet is parked, kept or taxis to after landing is in the area of a catapult in use then, whatever type stands there', () => {
  assert.deepEqual(clearCatapults(plan), ['1', '2']);
  for (const [setFor, catapults] of [['LAUNCH', ['1', '2', '3', '4']], ['BOTH', ['1', '2']]]) {
    const places = { ...Object.fromEntries([...plan.order[setFor], ...plan.keep[setFor]].map(n => [n, g.placeAt(plan, String(n))])), ...(setFor === 'BOTH' ? Object.fromEntries(plan.landing.map((p, i) => [`after landing ${i + 1}`, at(p)])) : {}) };
    for (const [name, p] of Object.entries(places)) for (const type of Object.keys(TYPES)) {
      for (const no of catapults) assert.equal(isInCatapultArea(plan, p, no, type), false, `${setFor} ${type} on ${name}, catapult ${no}`);
      assert.equal(isLaunchArea(plan, setFor, p, type), false);
    }
  }
});

test('the area of a catapult: as wide as a tanker with its wings open, to the edge of the deck, by the outline of what stands there', () => {
  const hawkeye = { f: 66, r: 33, h: -90 }; // hit by the tanker on catapult 1 on 2026-12-28
  assert.equal(isInCatapultArea(plan, hawkeye, '1', 'E2'), true);
  assert.equal(isLaunchArea(plan, 'LAUNCH', hawkeye, 'E2'), true);
  assert.equal(isLaunchArea(plan, 'RECOVERY', hawkeye, 'E2'), false);
  assert.equal(isInCatapultArea(plan, { f: 165, r: 7, h: 0 }, '1', 'FA18'), true, 'beyond 95 m, still on deck');
  assert.equal(isInCatapultArea(plan, { f: 40, r: 32, h: -90 }, '1', 'E2'), false);
  assert.deepEqual([{ f: 80, r: 32.5, h: 0 }, { f: 80, r: 32.5, h: -90 }].map(p => isInCatapultArea(plan, p, '1', 'FA18')), [false, true], 'its nose reaches in');
});

test('the names and the numbers of places; off the deck and on the island nothing stands', () => {
  assert.equal(g.nameAt(plan, { f: 146, r: 10, h: 0 }), 'BS1');
  assert.equal(g.spotAt(plan, { f: -11.5, r: 33, h: 0 }), 5);
  assert.equal(g.spotAt(plan, { f: 0, r: 0, h: 0 }), null);
  assert.equal(g.placeAt(plan, 'constructor'), null);
  assert.equal(g.isOnDeck(plan, { f: -55, r: 32 }), false, 'the island');
  assert.equal(g.isOnDeck(plan, { f: 140, r: 30 }), false, 'the water');
  assert.equal(g.isInLandingArea(plan, { f: -30, r: -12, h: 0 }), true);
  assert.equal(g.isInLandingArea(plan, { f: -30, r: 7, h: -90 }), true, 'its nose reaches in');
});
