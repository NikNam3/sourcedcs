// What a strip tells the aircraft (src/flight/cleared-path.js): the fixes still ahead from the place alone, and one
// answer for each way a flight can be cleared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { assignedAltFt, directFix, routeLeft, clearedPath } = require('../src/flight/cleared-path.js');

// AAA, BBB, CCC eastbound along 38 N, then DDD to the north of CCC; OFFFF lies off the route.
const POINTS = { AAA: { lat: 38, lon: 30 }, BBB: { lat: 38, lon: 31 }, CCC: { lat: 38, lon: 32 }, DDD: { lat: 39, lon: 32 }, OFFFF: { lat: 37, lon: 31 } };
const pointOf = (name) => POINTS[name] ?? null;
const ROUTE = ['AAA', 'UL333', 'BBB', 'ZZZZZ', 'CCC', 'DDD'];
const left = (lat, lon, route = ROUTE) => routeLeft(route, { lat, lon }, pointOf);

test('routeLeft: before the first fix, on a leg, at a turn, after a heading off the route, after the last fix', () => {
  assert.deepEqual(left(38, 29), ['AAA', 'BBB', 'CCC', 'DDD'], 'airways and unknown names are left out');
  assert.deepEqual(left(38, 30.5), ['BBB', 'CCC', 'DDD']);
  assert.deepEqual(left(38, 30.98), ['CCC', 'DDD'], 'within 1.5 NM a fix is passed');
  assert.deepEqual(left(38.01, 31.98), ['DDD'], 'at the turn');
  assert.deepEqual(left(37.95, 32.06), ['DDD'], 'round the outside of the turn');
  assert.deepEqual(left(38.4, 31.4), ['CCC', 'DDD'], 'off to the side: the nearest leg');
  assert.deepEqual(left(39.5, 32), [], 'after the last');
  assert.deepEqual(left(39, 32), []);
  assert.deepEqual(left(38, 29, ['BBB']), ['BBB'], 'one fix');
  assert.deepEqual(left(38, 29, []), []);
  assert.deepEqual(left(38, 29, undefined), []);
});

const lateral = (state, values = {}) => ({ lateral: { state, values: { route: ROUTE, fix: null, heading: null, hold: null, ...values } } });
const HOLD = { fix: 'BBB', dir: 'W', legNm: 10, legMin: null, turns: 'R', efc: 1, noDelay: false, via: null };

test('clearedPath in ROUTE, DIRECT, VECTORED and HOLDING', () => {
  const at = { lat: 38, lon: 30.5 };
  const says = (facts, p = at) => clearedPath(facts, p, pointOf);
  const none = { headingMag: null, fixes: [], hold: null, altFt: null, kt: null };
  assert.deepEqual(says(lateral('ROUTE')), { ...none, fixes: ['BBB', 'CCC', 'DDD'] });
  assert.deepEqual(says({ ...lateral('ROUTE'), vertical: { values: { alt: 350 } }, speed: { values: { kt: 420 } } }),
    { ...none, fixes: ['BBB', 'CCC', 'DDD'], altFt: 35000, kt: 420 });
  assert.deepEqual(says(lateral('DIRECT', { fix: 'OFFFF' })).fixes, ['OFFFF', 'CCC', 'DDD'], 'the fix, then the route from there');
  assert.deepEqual(says(lateral('DIRECT', { fix: 'OFFFF' }), POINTS.OFFFF).fixes, ['CCC', 'DDD'], 'passed');
  assert.deepEqual(says(lateral('DIRECT', { fix: 'OFFFF' }), { lat: 37.5, lon: 31.5 }).fixes, ['CCC', 'DDD'], 'on its way back to the route');
  assert.deepEqual(says(lateral('VECTORED', { heading: 40 })), { ...none, headingMag: 40 });
  assert.deepEqual(says(lateral('VECTORED', { heading: 'RH' })), none, 'nothing says where to: it keeps its heading');
  assert.deepEqual(says(lateral('HOLDING', { hold: HOLD })), { ...none, hold: HOLD, fixes: ['BBB'] });
  assert.deepEqual(says(null), none);
});

test('the assigned altitude is the one, else the top of a block', () => {
  assert.equal(assignedAltFt({ vertical: { values: { alt: 120, hi: null } } }), 12000);
  assert.equal(assignedAltFt({ vertical: { values: { alt: null, lo: 200, hi: 240 } } }), 24000);
  assert.equal(assignedAltFt({ vertical: { values: { alt: null, hi: null } } }), null);
  assert.equal(assignedAltFt({}), null);
  assert.equal(directFix(lateral('DIRECT', { fix: 'OFFFF' })), 'OFFFF');
  assert.equal(directFix(lateral('ROUTE')), null);
});
