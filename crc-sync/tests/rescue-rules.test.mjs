// The rescue helicopter's pattern, its times and its spot, without a DCS (src/ship/rescue/, src/flight-runtime/ships/rescue/{when,spot}.js, ADR 0230).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { SHAPE, rescueWay } = require('../src/ship/rescue/pattern.js');
const { timesOf, isPutDue, staysUp } = require('../src/flight-runtime/ships/rescue/when.js');
const { spotFor, isOnSpot } = require('../src/flight-runtime/ships/rescue/spot.js');
const { shutLua, spawnLua } = require('../src/flight-runtime/ships/rescue/dcs-rescue-lua.js');
const { planeAt } = require('../src/ship/plane.js');
const { projectPos } = require('../src/geo.js');
const NIMITZ = require('../src/flight/ship/deck/plans/index.js').NIMITZ;

const NOW = Date.UTC(2020, 5, 1, 12);
const MIN = 60_000;
const RAD = Math.PI / 180;
const moved = (p, deg, nm) => { const [lat, lon] = projectPos(p.lat, p.lon, deg, nm * 1852); return { lat, lon }; };
const COURSE = 70;
const shipAt = (at) => ({ ...moved({ lat: 35, lon: 34.8 }, COURSE, 25 * (at - NOW) / 3_600_000), courseDeg: COURSE });
const fromShip = (p, at) => {
  const { x, y } = planeAt(shipAt(at)).toXY(p);
  const [sin, cos] = [Math.sin(COURSE * RAD), Math.cos(COURSE * RAD)];
  return { aheadNm: x * sin + y * cos, rightNm: x * cos - y * sin };
};

test('the pattern: starboard, 045 to 110 relative, a mile abeam, three out, round to the right (CV NATOPS 3.6.2)', () => {
  const on = Array.from({ length: 200 }, (_, i) => SHAPE.at(SHAPE.nm * i / 200));
  for (const { aheadNm, rightNm } of on) {
    const deg = Math.atan2(rightNm, aheadNm) / RAD;
    assert.ok(deg > 44.9 && deg < 110.1 && rightNm > 0.999 && Math.hypot(aheadNm, rightNm) < 3.001, `${aheadNm} / ${rightNm}`);
  }
  const turned = on.reduce((sum, a, i) => { const b = on[(i + 1) % on.length]; return sum + a.aheadNm * b.rightNm - b.aheadNm * a.rightNm; }, 0);
  assert.ok(turned > 0, 'clockwise');
});

test('from the port side it goes round her stern, and then stays a mile away', () => {
  const start = moved(moved(shipAt(NOW), COURSE, -0.5), COURSE + 90, -0.6);
  const { points } = rescueWay({ from: start, now: NOW, frameAt: shipAt });
  const rel = points.map(p => ({ ...fromShip(p, p.at), at: p.at }));
  for (let i = 1; i < rel.length; i++) if (rel[i - 1].rightNm < 0 !== rel[i].rightNm < 0) assert.ok(Math.max(rel[i - 1].aheadNm, rel[i].aheadNm) < -1, 'astern');
  assert.ok(rel.filter(p => p.at > NOW + 5 * MIN).every(p => p.rightNm > 0.95 && Math.hypot(p.aheadNm, p.rightNm) < 3.1));
  assert.ok(rel.at(-1).at - NOW > 23 * MIN);
  for (let i = 1; i < points.length; i++) assert.ok(planeAt(points[i]).toXY(points[i - 1]).x ** 2 + planeAt(points[i]).toXY(points[i - 1]).y ** 2 > 0.2 ** 2, 'no two places in one');
});

test('when it goes up, and when it goes home', () => {
  const w = (state, inMin) => ({ state, startAt: NOW + inMin * MIN });
  const times = (...windows) => timesOf(windows, NOW);
  assert.deepEqual([40, 34, 9, 7].map(min => isPutDue(times(w('PLANNED', min)))), [false, true, true, false]);
  assert.equal(isPutDue(times(w('OPEN', -5), w('PLANNED', 20))), false, 'never while a window runs');
  const up = (inMin, more = {}) => staysUp(times(w('DONE', -30), w('LOCKED', inMin)), { fuelLb: 2000, isGoing: false, ...more });
  assert.deepEqual([up(45), up(60)], [true, false]);
  assert.deepEqual([up(45, { fuelLb: 700 }), up(10, { fuelLb: 700 }), up(10, { fuelLb: 300 })], [false, true, false]);
  assert.deepEqual([up(30, { isGoing: true }), up(10, { isGoing: true })], [false, true]);
  assert.equal(staysUp(times(w('CLOSING', -20)), { fuelLb: 700, isGoing: false }), true, 'the last jets are still coming');
  assert.equal(staysUp(times(), { fuelLb: null, isGoing: false }), false);
});

test('its spot: free or not, and the ones that have to be shut', () => {
  assert.deepEqual(spotFor(NIMITZ, null, [], NOW), { shut: ['1', '2', '3', '4', '5', '6'] });
  assert.deepEqual(spotFor(NIMITZ, null, [{ f: -96, r: -34 }], NOW), { why: 'SPOT_TAKEN' });
  assert.deepEqual(spotFor(NIMITZ, null, [{ f: 140, r: 2 }], NOW), { why: 'DECK_BUSY' }, 'nothing is put beside a pilot');
  const jet = (at) => ({ type: 'FA18', state: 'STANDING', at, to: null, queue: null });
  const deck = (jets, lift4 = 'AT_DECK') => ({ plan: NIMITZ, jets, units: [], towed: {}, lifts: { 4: { state: lift4 } } });
  assert.deepEqual(spotFor(NIMITZ, deck({ 403: jet({ f: 149.4, r: -8, h: 148 }) }), [], NOW), { shut: ['2', '3', '4', '5', '6'] }, 'a cold jet shuts one itself');
  assert.deepEqual(spotFor(NIMITZ, deck({}, 'AT_HANGAR'), [], NOW), { why: 'SPOT_TAKEN' }, 'there is a hole');
  assert.deepEqual([[-80, -28], [-50, -28], [147, 0]].map(([f, r]) => isOnSpot(NIMITZ, { f, r })), [true, false, false]);
});

test('the display helicopters are taken away by DCS itself, and it is not made without them', () => {
  assert.match(shutLua({ name: 'N', ship: 'S', spots: [{ no: '1', f: 147, r: -0.2 }] }), /timer\.scheduleFunction.*destroy.*getTime\(\)\+20/);
  const lua = spawnLua({ name: 'N', ship: 'S', type: 'SH-60B', side: '612', callsign: 'ANGEL51', mhz: 307.5, shut: { spots: ['1'] } });
  assert.match(lua, /"N-SHUT1".*SPOT_OPEN/);
  assert.match(lua, /Category\.HELICOPTER.*uncontrolled=false/);
  assert.match(lua, /TakeOffParkingHot/);
});
