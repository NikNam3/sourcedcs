// What one jet does at the ship, second by second (state page A1-A5, A10; src/ship/measured/jet.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DECK, REST_M, shipAt, deckJet, finalJet, patternJet, offset, onFinal } from './helpers/ship-sea.mjs';

const require = createRequire(import.meta.url);
const { frameOf } = require('../src/ship/measured/frame.js');
const { stepJet } = require('../src/ship/measured/jet.js');

const ship = shipAt({ headingDeg: 40, kt: 22 });
const place = (jet) => frameOf(ship, DECK).placeOf(jet);

/** Runs it through `jets`, one a second; answers the last memory, the phases in order and every pass. */
function fly(jets, was = null) {
  const phases = was ? [was.phase] : [];
  const passes = [];
  jets.forEach((jet, i) => {
    was = stepJet(was, place(jet), (was?.at ?? -1000) + 1000, DECK);
    if (was.phase !== phases.at(-1)) phases.push(was.phase);
    if (was.passed) passes.push(was.passed.touched);
  });
  return { was, phases, passes };
}
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const NM_S = 113 / 3600;   // closing speed on the final
const M_S = NM_S * 1852;
const parked = times(5, () => deckJet(ship, 60, 18));
const stroke = times(3, (i) => deckJet(ship, 80 + i * 35, 18, { kt: 60 + i * 40 }));
const away = (n, altM = 60) => times(n, (i) => ({ ...deckJet(ship, 230 + i * 80, 18), kt: 170, altM: altM + i * 5, climbMs: 5 }));
const down = (from, to) => times(Math.round((from - to) / NM_S), (i) => finalJet(ship, from - i * NM_S));
const overDeck = (altM) => times(9, (i) => ({ ...finalJet(ship, 0), ...onFinal(ship, 200 - i * M_S), altM, climbMs: 0 }));
const climbOut = times(12, (i) => ({ ...finalJet(ship, 0), ...onFinal(ship, -330 - i * M_S), altM: 40 + i * 6, climbMs: 6 }));
const stopped = times(6, () => deckJet(ship, -20, -14));

test('a launch: on deck, the stroke still counts as deck, then the air, and it says that it left', () => {
  const { phases, was, passes } = fly([...parked, ...stroke, ...away(5)]);
  assert.deepEqual([phases, was.hasLeftDeck, passes], [['DECK', 'AIR'], true, []]);
  assert.equal(was.leftAt, 9000, 'the second time it is seen off the bow');
});

test('taxiing is deck, a jet beside the ship in the water is not a launch', () => {
  assert.deepEqual(fly([...parked, ...times(10, (i) => deckJet(ship, 60 - i * 10, 18, { kt: 34 }))]).phases, ['DECK']);
  assert.equal(fly([...parked, ...times(5, () => ({ ...deckJet(ship, 0, 70), altM: 2 }))]).was.hasLeftDeck, false);
});

test('a trap: final, then deck, no pass', () => {
  const { phases, passes, was } = fly([...down(4, 0.15), ...overDeck(REST_M).slice(0, 2), ...stopped]);
  assert.deepEqual([phases, passes, was.hasLanded], [['AIR', 'FINAL', 'DECK'], [], true]);
});

test('a bolter or touch and go: one pass, touched; and the next one counts too', () => {
  const once = [...down(3, 0.15), ...overDeck(REST_M + 1), ...climbOut];
  assert.deepEqual(fly(once).passes, [true]);
  assert.deepEqual(fly([...once, ...away(30), ...once]).passes, [true, true]);
  assert.equal(fly(once).was.phase, 'AIR');
});

test('waved off over the deck, and before it: one pass each, not touched', () => {
  assert.deepEqual(fly([...down(3, 0.15), ...overDeck(REST_M + 14), ...climbOut]).passes, [false]);
  const early = times(12, (i) => finalJet(ship, 0.6 - i * NM_S, { altM: 60 + i * 6, climbMs: 6 }));
  assert.deepEqual(fly([...down(3, 0.6), ...early, ...climbOut]).passes, [false]);
});

test('turned away from a final far out is no pass', () => {
  assert.deepEqual(fly([...down(8, 6), ...times(20, (i) => finalJet(ship, 6, { courseDeg: 100, climbMs: 0 }))]).passes, []);
});

test('800 ft for the break reports nothing', () => {
  const initial = times(120, (i) => ({ ...onFinal(ship, (3 - i * 0.08) * 1852), altM: 244, courseDeg: 40, kt: 350, climbMs: 0 }));
  assert.deepEqual([fly(initial).phases, fly(initial).passes], [['AIR'], []]);
});

test('the downwind after the break is the pattern, through the turn to the final and the deck', () => {
  const turn = times(20, (i) => ({ ...offset(ship, -1100 - 300 * Math.sin(i * 0.157), -2200 + i * 105), altM: 170 - i * 4, courseDeg: 220 - i * 9, kt: 140, climbMs: -3 }));
  const { phases, passes } = fly([...times(10, () => patternJet(ship)), ...turn, ...down(0.6, 0.15), ...overDeck(REST_M).slice(0, 2), ...stopped]);
  assert.deepEqual([phases, passes], [['AIR', 'PATTERN', 'FINAL', 'DECK'], []]);
});

test('a jet on the downwind that leaves is in the air again, with no pass', () => {
  const leaves = times(40, (i) => ({ ...offset(ship, -500 - i * 250, -2200), altM: 183 + i * 30, courseDeg: 220, kt: 300, climbMs: 30 }));
  const { phases, passes } = fly([...times(10, () => patternJet(ship)), ...leaves]);
  assert.deepEqual([phases, passes], [['AIR', 'PATTERN', 'AIR'], []]);
});

test('a departure straight ahead, and a transit across the final, are only in the air', () => {
  assert.deepEqual(fly([...parked, ...stroke, ...away(60)]).phases, ['DECK', 'AIR']);
  assert.deepEqual(fly(times(30, (i) => ({ ...finalJet(ship, 5), courseDeg: 120, climbMs: -5 }))).phases, ['AIR']);
});

test('level at 1,200 ft is not yet a final, going down is', () => {
  const level = times(60, (i) => finalJet(ship, 6 - i * NM_S, { altM: 366, climbMs: 0 }));
  assert.deepEqual(fly(level).phases, ['AIR']);
  assert.deepEqual(fly([...level, ...down(3.9, 3)]).phases, ['AIR', 'FINAL']);
});

test('no velocity: where it stands is known, what it flies is not', () => {
  assert.deepEqual(fly(times(5, () => deckJet(ship, 0, 0, { courseDeg: null, kt: null }))).phases, ['DECK']);
  assert.deepEqual(fly(times(9, () => ({ ...finalJet(ship, 2), courseDeg: null, kt: null }))).phases, ['AIR']);
});

test('review 1: high over her final is no final; nor is coming down to 800 ft for the break', () => {
  assert.deepEqual(fly(times(200, (i) => finalJet(ship, 8 - i * 0.08, { altM: 9000 - i * 5, climbMs: -5, kt: 290 }))).phases, ['AIR']);
  const initial = times(90, (i) => ({ ...onFinal(ship, (5 - i * 0.08) * 1852), altM: Math.max(244, 366 - i * 5), courseDeg: 40, kt: 330, climbMs: i < 25 ? -5 : 0 }));
  assert.deepEqual(fly(initial).phases, ['AIR']);
});

test('review 7: a short climb back to the glidepath is no wave off', () => {
  const low = times(8, (i) => finalJet(ship, 2.3 - i * NM_S, { altM: REST_M + 200 + i * 2.5, climbMs: 2.5 }));
  assert.deepEqual(fly([...down(4, 2.3), ...low, ...down(2.05, 0.15), ...overDeck(REST_M).slice(0, 2), ...stopped]).passes, []);
});

test('review 5: waved off in the turn, past her beside the deck: a pass', () => {
  const turn = times(12, (i) => ({ ...offset(ship, -1100, -1500 + i * 60), altM: 120, courseDeg: 130 - i * 8, kt: 140, climbMs: -2 }));
  const beside = times(30, (i) => ({ ...offset(ship, -1000 + i * 60, 150), altM: 110 + i * 3, courseDeg: 40, kt: 150, climbMs: 3 }));
  const { passes, phases } = fly([...times(10, () => patternJet(ship)), ...turn, ...beside]);
  assert.deepEqual([passes, phases.at(-1)], [[false], 'AIR']);
});
