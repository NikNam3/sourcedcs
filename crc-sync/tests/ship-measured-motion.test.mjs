// The carrier's machine out of her course, her speed and the wind (state page C1-C6; src/ship/measured/motion.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { stepMotion } = require('../src/ship/measured/motion.js');
const { deckAir } = require('../src/ship/measured/deck-air.js');

const WIND = { fromDeg: 0, kt: 10, gustKt: 0 };
const INTO = { courseDeg: 9, kt: 17 };   // about 27 kt, straight down the landing area
const AWAY = { courseDeg: 120, kt: 17 };

/** Runs her through legs `[seconds, { courseDeg, kt, wind }]`, one step a second; answers what she did, each change once. */
function sail(legs, { wasSteady = false } = {}) {
  let was = null;
  let at = 0;
  const seen = [];
  for (const [seconds, leg] of legs) {
    for (let i = 0; i < seconds; i++, at += 1000) {
      const course = typeof leg.courseDeg === 'function' ? leg.courseDeg(i) : leg.courseDeg;
      was = stepMotion(was, { at, kt: leg.kt, courseDeg: course, wind: leg.wind === undefined ? WIND : leg.wind, deckDeg: 9, minWindKt: 22, wasSteady });
      if (was.state !== seen.at(-1)?.[0]) seen.push([was.state, at / 1000]);
    }
  }
  return { was, seen, states: seen.map(([s]) => s) };
}

test('nothing is said in the first seconds, then on her way', () => {
  const { seen } = sail([[60, AWAY]]);
  assert.deepEqual(seen, [[null, 0], ['ON_THE_WAY', 10]]);
});

test('she turns into the wind: TURNING, STEADYING, and STEADY 5 min later (C1, C3, C4)', () => {
  const turn = (i) => 120 - i * 0.5;
  const { seen } = sail([[60, AWAY], [222, { courseDeg: turn, kt: 17 }], [360, INTO]]);
  assert.deepEqual(seen.map(([s]) => s), [null, 'ON_THE_WAY', 'TURNING', 'STEADYING', 'STEADY']);
  assert.ok(seen[2][1] <= 66, `turning seen at ${seen[2][1]}`);
  assert.equal(seen[4][1] - seen[3][1], 300);
});

test('straight again off the wind is her way (C2)', () => {
  assert.deepEqual(sail([[30, INTO], [90, { courseDeg: (i) => 9 + i, kt: 17 }], [60, { courseDeg: 99, kt: 17 }]]).states, [null, 'STEADYING', 'TURNING', 'ON_THE_WAY']);
});

test('STEADY and the wind leaves the limits: alarm, and STEADY at once when it is right again (C5, C4)', () => {
  const slack = { ...INTO, wind: { fromDeg: 0, kt: 2, gustKt: 0 } };
  const off = sail([[320, INTO], [20, slack]]);
  assert.deepEqual([off.was.state, off.was.isWindAlarm], ['STEADYING', true]);
  const { seen, was } = sail([[320, INTO], [20, slack], [5, INTO]]);
  assert.deepEqual([seen.at(-1), was.isWindAlarm], [['STEADY', 340], false]);
});

test('STEADY and she turns (C6): the 5 min start again', () => {
  const { states, was } = sail([[320, INTO], [40, { courseDeg: (i) => 9 + i, kt: 17 }], [60, { courseDeg: 8, kt: 17 }]]);
  assert.deepEqual(states, [null, 'STEADYING', 'STEADY', 'TURNING', 'STEADYING']);
  assert.equal(was.isWindAlarm, false);
});

test('she speeds up on a straight course: STEADYING from then; slower again before the 5 min, on her way', () => {
  const slow = { courseDeg: 9, kt: 8 };
  assert.deepEqual(sail([[30, slow], [60, INTO], [30, slow]]).states, [null, 'ON_THE_WAY', 'STEADYING', 'ON_THE_WAY']);
});

test('unknown wind makes nobody STEADY and ends nothing', () => {
  assert.deepEqual(sail([[400, { ...INTO, wind: null }]]).states, [null, 'ON_THE_WAY']);
  assert.equal(sail([[320, INTO], [60, { ...INTO, wind: null }]]).was.state, 'STEADY');
});

test('a window runs already when she is first measured: no 5 min', () => {
  assert.deepEqual(sail([[30, INTO]], { wasSteady: true }).seen, [[null, 0], ['STEADY', 10]]);
});

test('through north is no turn', () => {
  assert.deepEqual(sail([[60, { courseDeg: (i) => (i % 2 ? 359.8 : 0.2), kt: 17 }]]).states, [null, 'STEADYING']);
});

test('the wind at her deck is stronger than the mission\'s ground wind, a gust too', () => {
  const air = deckAir({ wind: { fromDegTrue: 56, speedMps: 2.4, turbulenceMps: 1 }, aloft: { at2000: { fromDegTrue: 44, speedMps: 6.2 }, at8000: { fromDegTrue: 44, speedMps: 6.2 } } });
  assert.ok(Math.abs(air.kt - 5.4) < 0.1, `${air.kt}`);
  assert.deepEqual([Math.round(air.fromDeg), Math.round(air.gustKt * 10) / 10], [56, 2.2]);
  assert.equal(deckAir(null), null);
});

test('review 4: aimed at exactly the least wind, a third of a knot slow now and then: STEADY, and it stays', () => {
  const wind = { fromDeg: 0, kt: 0, gustKt: 0 };
  const kt = 22 / Math.cos(9 * Math.PI / 180);
  const legs = Array.from({ length: 20 }, () => [[59, { courseDeg: 0, kt, wind }], [1, { courseDeg: 0, kt: kt - 0.3, wind }]]).flat();
  assert.deepEqual(sail(legs).states, [null, 'STEADYING', 'STEADY']);
  assert.equal(sail([[320, { courseDeg: 0, kt, wind }], [5, { courseDeg: 0, kt: kt - 1.2, wind }]]).was.state, 'STEADY');
  assert.equal(sail([[320, { courseDeg: 0, kt, wind }], [5, { courseDeg: 0, kt: kt - 2, wind }]]).was.isWindAlarm, true);
});
