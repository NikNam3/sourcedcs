/* The flight deck's geometry (src/ship/deck/geometry.js) on the plan NIMITZ. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const g = require('../src/flight/ship/deck/geometry.js');
const { isInCatapultArea, isLaunchArea, clearCatapults } = require('../src/flight/ship/deck/catapult-area.js');
const { candidates } = require('../src/flight/ship/deck/layout.js');
const { gapOf } = require('../src/flight/ship/deck/outline.js');
const { TYPES } = require('../src/flight/ship/deck/types.js');
const at = ([f, r, h]) => ({ f, r, h });

const SETS = { LAUNCH: ['1', '2', '3', '4'], RECOVERY: [], BOTH: ['1', '2'] };
const empty = (setFor) => ({ plan, setFor, jets: {}, units: [], landers: 0, lifts: {} });

test('the names are places on deck; the spots kept and those jets taxi to after landing are clear of every catapult in use', () => {
  for (const name of Object.keys(plan.places)) assert.ok(g.isOnDeck(plan, g.placeAt(plan, name)), name);
  assert.deepEqual(clearCatapults(plan), ['1', '2']);
  // DCS's first and seventh places after landing lie with a nose across the starboard foul line: a jet there fouls, and is moved (human, 2026-12-30)
  assert.deepEqual(plan.landing.map(at).map((p, i) => (g.isInLandingArea(plan, p) ? i + 1 : null)).filter(Boolean), [1, 7]);
  for (const [setFor, catapults] of Object.entries(SETS)) {
    const places = [...plan.keep[setFor].map(n => g.placeAt(plan, String(n))), ...(setFor === 'BOTH' ? plan.landing.map(at) : [])];
    for (const p of places) for (const type of Object.keys(TYPES)) for (const no of catapults) assert.equal(isInCatapultArea(plan, p, no, type), false, `${setFor} ${type} ${JSON.stringify(p)} catapult ${no}`);
  }
});

test('wherever the search may park a jet it is on deck, clear of the catapults in use, of the landing area then and of the spots kept', () => {
  for (const [setFor, catapults] of Object.entries(SETS)) for (const type of ['FA18', 'F14', 'E2']) {
    const all = candidates(empty(setFor), setFor, type);
    assert.ok(all.length > 50, `${setFor} ${type}: ${all.length}`);
    for (const p of all) {
      const text = `${setFor} ${type} ${JSON.stringify(p)}`;
      assert.ok(g.isOnDeck(plan, p), text);
      for (const no of catapults) assert.equal(isInCatapultArea(plan, p, no, type), false, text);
      if (setFor !== 'LAUNCH') assert.equal(g.isInLandingArea(plan, p), false, text);
      for (const no of plan.keep[setFor]) assert.ok(gapOf({ ...p, type }, { ...g.placeAt(plan, String(no)), type: 'FA18' }) > 0.5, `${text} spot ${no}`);
    }
  }
});

test('the area of a catapult: between its foul lines, to the edge of the deck, by the outline of what stands there', () => {
  const hawkeye = { f: 66, r: 33, h: -90 }; // hit by the tanker on catapult 1 on 2026-12-28
  assert.equal(isInCatapultArea(plan, hawkeye, '1', 'E2'), true);
  assert.equal(isLaunchArea(plan, 'LAUNCH', hawkeye, 'E2'), true);
  assert.equal(isLaunchArea(plan, 'RECOVERY', hawkeye, 'E2'), false);
  assert.equal(isInCatapultArea(plan, { f: 165, r: 7, h: 0 }, '1', 'FA18'), true, 'beyond 95 m, still on deck');
  assert.equal(isInCatapultArea(plan, { f: 40, r: 32, h: -90 }, '1', 'E2'), false);
  assert.deepEqual([{ f: 80, r: 36, h: 0 }, { f: 80, r: 36, h: -90 }].map(p => isInCatapultArea(plan, p, '1', 'FA18')), [false, true], 'its nose reaches in');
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

test('the landing area ends at the foul lines, and a wingtip inside them counts', () => {
  // beside the middle of the deck: the starboard line stands 17.86 m right there, the port line 19.5 m left
  const T = 9.14 * Math.PI / 180, at = (right, type = 'FA18', h = -9) => g.isInLandingArea(plan, { f: -45 + right * Math.sin(T), r: -10.5 + right * Math.cos(T), h, type });
  assert.deepEqual([at(14), at(21.9), at(22.2)], [true, true, false], 'a wingtip over the starboard line by a hand');
  assert.deepEqual([at(-23.6), at(-23.9)], [true, false], 'and over the port one');
  assert.deepEqual([at(27, 'FA18', -99), at(27, 'F14', -99)], [false, true], 'the longer nose of an F-14');
  assert.deepEqual([at(26.3, 'FA18', -99), at(26.7, 'FA18', -99)], [true, false]);
});

test('a catapult ends at its foul lines; one without painted lines at half the widest wingspan either side of its track', () => {
  const { isInCatapultArea } = require('../src/flight/ship/deck/catapult-area.js');
  const is = (no, f, r, h = 0) => isInCatapultArea(plan, { f, r, h }, no, 'FA18'); // a Hornet reaches 4.2 m to each side
  assert.deepEqual([is('1', 60, 36.3), is('1', 60, 36.6)], [true, false], 'catapult 1, its starboard line');
  assert.deepEqual([is('1', 60, 5.2), is('1', 60, 4.9)], [true, false], 'and its port one');
  assert.deepEqual([is('2', 60, 9.1), is('2', 60, 9.4), is('2', 60, -15.4), is('2', 60, -15.8)], [true, false, true, false], 'catapult 2');
  const [f, r, h] = plan.catapults[3], T = h * Math.PI / 180, beside = (m) => is('3', f + 10 * Math.cos(T) - m * Math.sin(T), r + 10 * Math.sin(T) + m * Math.cos(T), h);
  assert.deepEqual([beside(16.4), beside(16.7), beside(-16.4), beside(-16.7)], [true, false, true, false], 'catapult 3: 12.3 m and its own 4.2');
});
