// What a strip tells the aircraft (src/flight/cleared-path.js): what it has flown over since its clearance, the fixes still
// ahead after that, and one answer for each way a flight can be cleared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { assignedAltFt, directFix, flownOn, clearedPath, onwardFixes } = require('../src/flight/cleared-path.js');

// AAA, BBB, CCC eastbound along 38 N, then DDD to the north of CCC; OFFFF lies off the route, south of the leg BBB-CCC.
const POINTS = { AAA: { lat: 38, lon: 30 }, BBB: { lat: 38, lon: 31 }, CCC: { lat: 38, lon: 32 }, DDD: { lat: 39, lon: 32 }, OFFFF: { lat: 37, lon: 31.3 } };
const pointOf = (name) => POINTS[name] ?? null;
const ROUTE = ['AAA', 'UL333', 'BBB', 'ZZZZZ', 'CCC', 'DDD'];
const lateral = (state, values = {}, version = 1) =>
  ({ lateral: { version, state, values: { route: ROUTE, instruction: null, fix: null, heading: null, hold: null, ...values } } });
const HOLD = { fix: 'BBB', dir: 'W', legNm: 10, legMin: null, turns: 'R', efc: 1, noDelay: false, via: null };

/** The Flown after being at each place in turn. */
const over = (facts, places, flown = null) => places.reduce((f, at) => flownOn(facts, f, typeof at === 'string' ? POINTS[at] : at, pointOf), flown);
const ahead = (facts, flown) => clearedPath(facts, flown, pointOf).fixes;

test('the fixes ahead are those not flown over yet, wherever the aircraft is', () => {
  const route = lateral('ROUTE');
  assert.deepEqual(ahead(route, null), ['AAA', 'BBB', 'CCC', 'DDD'], 'airways and unknown names are left out');
  assert.deepEqual(ahead(route, over(route, [{ lat: 38, lon: 30.5 }])), ['AAA', 'BBB', 'CCC', 'DDD'], 'beside the route nothing is flown over');
  assert.deepEqual(ahead(route, over(route, [{ lat: 38, lon: 29.98 }])), ['BBB', 'CCC', 'DDD'], 'within 1.5 NM a fix is passed');
  assert.deepEqual(ahead(route, over(route, ['AAA', 'CCC'])), ['BBB', 'CCC', 'DDD'], 'in order: only the next one counts');
  assert.deepEqual(ahead(route, over(route, ['AAA', 'BBB', 'CCC', 'DDD', { lat: 40, lon: 32 }])), [], 'after the last');
  const one = lateral('ROUTE', { route: ['BBB'] });
  assert.deepEqual(ahead(one, over(one, ['AAA'])), ['BBB']);
  assert.deepEqual(ahead(one, over(one, ['BBB', { lat: 38, lon: 31.6 }])), [], 'a route of one fix is over too');
  assert.deepEqual(ahead(lateral('ROUTE', { route: [] }), null), []);
  const there = lateral('ROUTE', { route: ['AAA', 'BBB', 'AAA'] });
  assert.deepEqual(ahead(there, over(there, ['AAA', 'BBB'])), ['AAA'], 'a fix named twice');
});

test('a new clearance starts anew; a route that begins with what is behind goes on', () => {
  const flown = over(lateral('ROUTE'), ['AAA', 'BBB']);
  assert.deepEqual(flown, { version: 1, behind: ['AAA', 'UL333', 'BBB'], fix: false });
  const on = (facts) => ahead(facts, flown);
  assert.deepEqual(on(lateral('ROUTE', {}, 2)), ['CCC', 'DDD'], 'own navigation resumed');
  assert.deepEqual(on(lateral('ROUTE', { route: ['AAA', 'UL333', 'BBB', 'OFFFF'] }, 2)), ['OFFFF'], 'its end amended');
  assert.deepEqual(on(lateral('ROUTE', { route: ['BBB', 'CCC'] }, 2)), ['BBB', 'CCC'], 'another route');
  const back = lateral('ROUTE', { route: ['AAA', 'UL333', 'BBB', 'CCC'], instruction: { kind: 'direct', fix: 'AAA' } }, 2);
  assert.deepEqual(on(back), ['AAA', 'BBB', 'CCC'], 'direct to a fix behind');
  assert.deepEqual(ahead(back, over(back, [{ lat: 38, lon: 31.2 }, 'AAA'], flown)), ['BBB', 'CCC'], 'and once there, on');
});

test('DIRECT off the route: the fix, then the route from there on', () => {
  const direct = lateral('DIRECT', { fix: 'OFFFF' }, 2);
  assert.deepEqual(ahead(direct, null), ['OFFFF', 'CCC', 'DDD'], 'AAA and BBB are abeam or behind it');
  assert.deepEqual(ahead(direct, over(direct, [{ lat: 38, lon: 30.5 }])), ['OFFFF', 'CCC', 'DDD']);
  const flown = over(direct, ['OFFFF', { lat: 37.5, lon: 31.7 }]);
  assert.deepEqual(ahead(direct, flown), ['CCC', 'DDD'], 'flown over');
  assert.deepEqual(ahead(direct, over(direct, ['CCC'], flown)), ['DDD']);
  assert.deepEqual(ahead(lateral('DIRECT', { fix: 'OFFFF' }, 3), flown), ['OFFFF', 'CCC', 'DDD'], 'told again: flown again');
  assert.deepEqual(ahead(lateral('DIRECT', { fix: 'NOWHERE' }), null), ['AAA', 'BBB', 'CCC', 'DDD'], 'a fix without a place is left out');
});

test('a heading and a hold: what is left of the route', () => {
  const onward = (facts, flown) => onwardFixes(facts, flown, pointOf);
  const flown = over(lateral('ROUTE'), ['AAA']);
  const heading = lateral('VECTORED', { heading: 40 }, 2);
  assert.deepEqual(onward(heading, over(heading, [{ lat: 38.3, lon: 30.6 }], flown)), ['BBB', 'CCC', 'DDD']);
  assert.deepEqual(onward(heading, over(heading, [{ lat: 38.1, lon: 31.2 }], flown)), ['CCC', 'DDD'], 'vectored past BBB');
  const hold = lateral('HOLDING', { hold: HOLD }, 2);
  assert.deepEqual(onward(hold, over(hold, ['BBB', { lat: 38, lon: 30.8 }, 'BBB'], flown)), ['BBB', 'CCC', 'DDD'], 'ahead as long as it holds there');
  assert.deepEqual(onward(lateral('HOLDING', { hold: { ...HOLD, fix: 'DDD' } }, 2), flown), ['DDD']);
  assert.deepEqual(onward(lateral('HOLDING', { hold: { ...HOLD, fix: 'OFFFF' } }, 2), flown), ['CCC', 'DDD'], 'off the route: from there');
  assert.deepEqual(onward(lateral('HOLDING', { route: [], hold: HOLD }, 2), flown), ['BBB'], 'no route left: on from the fix');
});

test('clearedPath in ROUTE, VECTORED and HOLDING', () => {
  const says = (facts) => clearedPath(facts, null, pointOf);
  const none = { headingMag: null, fixes: [], hold: null, altFt: null, kt: null, mach: null, crossings: [] };
  assert.deepEqual(says({ ...lateral('ROUTE'), vertical: { values: { alt: 350 } }, speed: { values: { kt: 420 } } }),
    { ...none, fixes: ['AAA', 'BBB', 'CCC', 'DDD'], altFt: 35000, kt: 420 });
  assert.equal(says({ speed: { values: { kt: null, mach: 0.78 } } }).mach, 0.78);
  assert.deepEqual(says(lateral('VECTORED', { heading: 40 })), { ...none, headingMag: 40 });
  assert.deepEqual(says(lateral('VECTORED', { heading: 'RH' })), none, 'nothing says where to: it keeps its heading');
  assert.deepEqual(says(lateral('HOLDING', { hold: HOLD })), { ...none, hold: HOLD, fixes: ['BBB'] });
  assert.deepEqual(says(null), none);
});

test('crossings: those at the fixes ahead, in their order, until the aircraft is over the fix', () => {
  const crossings = [{ fix: 'CCC', alt: 200, mode: 'AT' }, { fix: 'BBB', alt: 240, mode: 'AT_OR_ABOVE' }, { fix: 'OFFFF', alt: 100, mode: 'AT' }];
  const facts = (l) => ({ ...l, vertical: { values: { alt: 350, crossings } } });
  const route = facts(lateral('ROUTE'));
  const at = (place) => clearedPath(route, over(route, ['AAA', place]), pointOf, place).crossings.map(c => c.fix);
  assert.deepEqual(clearedPath(route, null, pointOf).crossings, [{ fix: 'BBB', altFt: 24000, mode: 'AT_OR_ABOVE' }, { fix: 'CCC', altFt: 20000, mode: 'AT' }]);
  assert.deepEqual(at({ lat: 38, lon: 30.98 }), ['BBB', 'CCC'], 'it turns already, and is not there yet');
  assert.deepEqual(at({ lat: 38, lon: 31.01 }), ['CCC']);
  assert.deepEqual(clearedPath(facts(lateral('VECTORED', { heading: 40 })), null, pointOf).crossings, []);
  assert.deepEqual(clearedPath(facts(lateral('HOLDING', { hold: HOLD })), null, pointOf).crossings.map(c => c.fix), ['BBB']);
});

test('the assigned altitude is the one, else the top of a block', () => {
  assert.equal(assignedAltFt({ vertical: { values: { alt: 120, hi: null } } }), 12000);
  assert.equal(assignedAltFt({ vertical: { values: { alt: null, lo: 200, hi: 240 } } }), 24000);
  assert.equal(assignedAltFt({ vertical: { values: { alt: null, hi: null } } }), null);
  assert.equal(assignedAltFt({}), null);
  assert.equal(directFix(lateral('DIRECT', { fix: 'OFFFF' })), 'OFFFF');
  assert.equal(directFix(lateral('ROUTE')), null);
});
