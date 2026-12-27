// When DCS gets an arrival to land, when its pilot goes around unasked (src/traffic/landing.js), and the steps of an aircraft
// that lands (src/traffic/phase.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inventedField } from './helpers/invented-approach.mjs';

const require = createRequire(import.meta.url);
const { fitToLand, isLeaving, ownGoAround } = require('../src/traffic/landing.js');
const { FLYING, STEPS, nextStep, isDcsOwn, isDown } = require('../src/traffic/phase.js');
const { procedureFrom } = require('../src/flight/approach-procedure.js');
const { projectPos } = require('../src/geo.js');

const END = 'QQQQ/23';
const NUMBERS = { releaseNm: 5, releaseMaxKt: 175, lastReleaseNm: 4, decideNm: 1.5 };
const { chart, geometry } = inventedField();
const procedure = procedureFrom(chart, geometry, { end: END, type: 'TAC' });
const path = (nm) => procedure.thresholdFt + 50 + nm * 6076.1 * Math.tan(3 * Math.PI / 180);

/** An aircraft `nm` before the threshold on the final course, but for what is said. */
function onFinal(nm, { besideNm = 0, acrossDeg = 0, highFt = 0, kt = 150, leg = 'FINAL' } = {}) {
  const c = procedure.courseTrue;
  const at = projectPos(procedure.threshold.lat, procedure.threshold.lon, c + 180, nm * 1852);
  const [lat, lon] = projectPos(at[0], at[1], c + 90, besideNm * 1852);
  return { lat, lon, course: (c + acrossDeg + 360) % 360, levelFt: path(nm) + highFt, groundKt: kt, approach: { leg } };
}
const fit = (nm, off, isTaken = true) => fitToLand(onFinal(nm, off), procedure, NUMBERS, { isTaken });

test('a landing DCS does not make: it speeds up, swings off the course or climbs', () => {
  const leaves = (nm, off) => isLeaving(onFinal(nm, off), procedure, NUMBERS);
  assert.deepEqual([leaves(4.5), leaves(0.1), leaves(3, { kt: 194 }), leaves(3, { besideNm: 0.45 }), leaves(3, { highFt: 750 })], [false, false, false, false, false]);
  assert.deepEqual([leaves(3, { kt: 196 }), leaves(3, { besideNm: -0.55 }), leaves(3, { highFt: 850 })], [true, true, true]);
});

test('DCS gets it between 5 and 4 NM, lined up and slow enough', () => {
  assert.deepEqual([5.05, 4.95, 4.05, 3.95].map(nm => fit(nm)), ['NOT_YET', 'FIT', 'FIT', 'TOO_LATE']);
  const limits = [[{ besideNm: 0.45 }, { besideNm: 0.55 }], [{ besideNm: -0.45 }, { besideNm: -0.55 }], [{ acrossDeg: 28 }, { acrossDeg: 32 }],
    [{ acrossDeg: -28 }, { acrossDeg: -32 }], [{ highFt: 780 }, { highFt: 820 }], [{ kt: 175 }, { kt: 176 }]];
  for (const [good, bad] of limits) assert.deepEqual([fit(4.5, good), fit(4.5, bad)], ['FIT', 'NOT_YET'], JSON.stringify(bad));
  assert.equal(fit(4.5, { leg: 'ARC' }), 'NOT_YET');
  assert.deepEqual([fit(4.5, {}, false), fit(3.9, {}, false)], ['NOT_YET', 'TOO_LATE'], 'one that is not in DCS cannot land');
});

test('no landing clearance: around at 1.5 NM where a human works the tower', () => {
  const why = (nm, q) => ownGoAround(nm, NUMBERS, { needsClearance: true, isCleared: false, onRunway: [], ...q });
  assert.deepEqual([1.55, 1.45, 1.05, 0.95].map(nm => why(nm)), [null, 'NO_CLEARANCE', 'NO_CLEARANCE', null]);
  assert.equal(why(1.4, { isCleared: true }), null);
  assert.equal(why(1.4, { needsClearance: false }), null, 'nobody there, or signed off on its final');
});

test('the runway not free: at once for what stands there, at 1 NM for what moves', () => {
  const why = (nm, groundSpeedKt) => ownGoAround(nm, NUMBERS, { needsClearance: true, isCleared: true, onRunway: [{ groundSpeedKt }] });
  assert.deepEqual([1.55, 1.45, 1.05, 0.95].map(nm => why(nm, 0)), [null, 'RUNWAY_NOT_FREE', 'RUNWAY_NOT_FREE', null]);
  assert.equal(why(1.4, null), 'RUNWAY_NOT_FREE', 'no speed known');
  for (const kt of [12, 90]) assert.deepEqual([1.45, 1.2, 1.1].map(nm => why(nm, kt)), [null, null, 'RUNWAY_NOT_FREE'], `${kt} kt`);
});

const NOTHING = { clearedEnd: END, fit: 'NOT_YET', goesAround: false, isRefused: false, isOnGround: false, isFollowing: false, stillS: 0, isPlayerNear: false };
const at = (name, forS = 0) => (name === 'FLYING' ? FLYING : { name, end: END, forS });
const go = (name, seen, { forS = 0, dtS = 1 } = {}) => {
  const { step, order, missed } = nextStep(at(name, forS), { ...NOTHING, ...seen }, dtS);
  return [step.name, order, missed];
};

test('from the approach to the landing, to the parking place, away', () => {
  assert.deepEqual(go('FLYING', {}), ['FLYING', null, false]);
  assert.deepEqual(go('FLYING', { fit: 'FIT' }), ['RELEASED', 'LAND', false]);
  assert.deepEqual(go('FLYING', { fit: 'TOO_LATE' }), ['FLYING', null, true]);
  assert.deepEqual(go('FLYING', { fit: 'FIT', clearedEnd: null }), ['FLYING', null, false], 'not cleared (any more)');
  assert.deepEqual(go('RELEASED', { fit: 'FIT' }), ['RELEASED', null, false], 'the landing is ordered once');
  assert.deepEqual(go('RELEASED', { isOnGround: true }), ['ROLLING_OUT', null, false]);
  assert.deepEqual(go('ROLLING_OUT', { stillS: 10 }), ['ROLLING_OUT', null, false]);
  assert.deepEqual(go('ROLLING_OUT', { stillS: 30 }), ['PARKED', null, false]);
  assert.deepEqual(go('PARKED', {}, { forS: 500 }), ['PARKED', null, false]);
  assert.deepEqual(go('PARKED', { isPlayerNear: true }, { forS: 900 }), ['PARKED', null, false]);
  assert.deepEqual(go('PARKED', {}, { forS: 600 }), ['PARKED', 'REMOVE', false]);
});

test('sent around: by the strip, by itself, by DCS; never on the ground', () => {
  assert.deepEqual(go('RELEASED', { clearedEnd: null }), ['BREAKING_OFF', 'BREAK', false], 'the strip says it already');
  assert.deepEqual(go('RELEASED', { clearedEnd: 'QQQQ/05' }), ['BREAKING_OFF', 'BREAK', false], 'another runway');
  assert.deepEqual(go('RELEASED', { goesAround: true }), ['BREAKING_OFF', 'BREAK', true]);
  assert.deepEqual(go('RELEASED', { isRefused: true }), ['BREAKING_OFF', 'BREAK', true]);
  assert.deepEqual(go('RELEASED', { clearedEnd: null, isOnGround: true }), ['ROLLING_OUT', null, false]);
  for (const name of ['ROLLING_OUT', 'PARKED']) assert.deepEqual(go(name, { clearedEnd: null, goesAround: true }), [name, null, false]);
});

test('breaking off: the points again every 5 s until it follows, a minute at most', () => {
  let step = at('BREAKING_OFF');
  const orders = [];
  for (let s = 1; step.name === 'BREAKING_OFF' && s < 100; s++) {
    const next = nextStep(step, { ...NOTHING, clearedEnd: null }, 1);
    if (next.order) orders.push([s, next.order]);
    step = next.step;
  }
  assert.deepEqual(orders.slice(0, 3), [[5, 'ROUTE'], [10, 'ROUTE'], [15, 'ROUTE']]);
  assert.deepEqual([orders.length, step], [11, FLYING]);
  assert.deepEqual(go('BREAKING_OFF', { isFollowing: true }), ['FLYING', null, false]);
  assert.deepEqual(go('BREAKING_OFF', { isOnGround: true }), ['ROLLING_OUT', null, false], 'too late, it had touched down');
  assert.deepEqual(go('BREAKING_OFF', { fit: 'FIT' }), ['BREAKING_OFF', null, false], 'cleared again: first it flies on');
});

test('whose the aircraft is in each step', () => {
  assert.deepEqual(STEPS.filter(name => isDcsOwn({ name })), ['COLD', 'TAXIING_OUT', 'TAKING_OFF', 'RELEASED', 'ROLLING_OUT', 'TAXIING_IN', 'PARKED']);
  assert.deepEqual(STEPS.filter(name => isDown({ name })), ['ROLLING_OUT', 'TAXIING_IN', 'PARKED']);
});
