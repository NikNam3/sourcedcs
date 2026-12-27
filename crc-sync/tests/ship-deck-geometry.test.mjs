/* The flight deck's geometry (src/ship/deck/geometry.js) on the plan NIMITZ. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const g = require('../src/flight/ship/deck/geometry.js');

test('every place is on deck, no two of one setting are in each other\'s way, and all are allowed for it', () => {
  for (const name of Object.keys(plan.places)) assert.ok(g.isOnDeck(plan, g.placeAt(plan, name)), name);
  for (const [setFor, names] of Object.entries(plan.order)) {
    for (const [i, a] of names.entries()) {
      const p = g.placeAt(plan, a);
      assert.ok(g.isAllowed(plan, setFor, p), `${setFor} ${a}`);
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
  for (const a of [...plan.order.LAUNCH, ...plan.order.BOTH]) for (const no of [1, 2]) assert.equal(g.isOnCatapult(plan, g.placeAt(plan, a), no), false, `${a} CAT ${no}`);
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

test('a tow goes straight when it is short, else along the middle; so far along it', () => {
  const short = g.wayTo({ f: 0, r: 30, h: 0 }, { f: 20, r: 30, h: 0 });
  assert.equal(short.length, 2);
  assert.equal(g.lengthOf(short), 20);
  const long = g.wayTo({ f: -90, r: 34, h: -90 }, { f: 100, r: 10, h: 0 });
  assert.deepEqual(long.map(p => p.r), [34, 0, 0, 10]);
  assert.equal(g.lengthOf(long), 34 + 190 + 10);
  assert.deepEqual(g.along(long, 34 + 95), { f: 5, r: 0, h: 0 });
  assert.deepEqual(g.along(long, 9999), { f: 100, r: 10, h: 0 });
});
