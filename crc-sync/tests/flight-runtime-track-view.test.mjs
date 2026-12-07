// The track view (STATE-MODEL-PLAN-S2 Task 8; questions.md Q32 b): one radar track turned into the Track the flight
// machines read, over the Incirlik fixture directory (Task 3). `trackOf(track)` is called once per track update and
// keeps the previous course per track (turning); `viewOf(trackId)` answers the last view without a new sample.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTrackView } = require('../src/flight-runtime/track-view.js');
const { createDirectory } = require('../src/facility/directory.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const config = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'efsp-facility-incirlik.json'), 'utf8'));
const directory = createDirectory([{ config }]);

const M_PER_FT = 0.3048;
const M_PER_NM = 1852;
const KT = 0.514444;
const THR05 = { lat: 36.99382, lon: 35.41255 };
const THR23 = { lat: 37.01027, lon: 35.43963 };
const HDG05 = 52.7;
const ELEV_M = 60;

/** The point `m` metres from `p` on true bearing `deg` (great circle, the earth radius haversine uses). */
function move(p, deg, m) {
  const R = 6371000; const rad = Math.PI / 180; const d = m / R; const th = deg * rad;
  const p1 = p.lat * rad; const l1 = p.lon * rad;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(th));
  const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: p2 / rad, lon: l2 / rad };
}
const MID = { lat: (THR05.lat + THR23.lat) / 2, lon: (THR05.lon + THR23.lon) / 2 };

const MISSION = { airports: [{ icao: 'LTAG', lat: MID.lat, lon: MID.lon, elev: ELEV_M }] };
const PHASE = { minGroundSpeedKt: 50, minAglFt: 200 };
const INDEX = { navPoints: new Map([['KEMER', { lat: 37.2, lon: 35.8 }]]), airports: new Map(), routeFixes: new Map() };

/** An airspace store fake: `jurisdictionAt` answers `answer(point)`, `jurisdictionAreas` the definitions. */
const airspacesOf = (answer = () => null, defs = []) => ({
  jurisdictionAt: (p) => answer(p), jurisdictionAreas: () => defs, isInsideJurisdictionOf: () => false,
});

/** A view with a settable clock; `over` replaces any dep. */
function viewWith(over = {}) {
  let t = 0;
  const view = createTrackView({
    directory, missionData: () => MISSION, pointIndex: () => INDEX, airspaces: airspacesOf(), phaseConfig: PHASE,
    transponders: { transponderOf: () => ({ code: '4621', ident: false, emergency: null }) },
    convergenceAt: () => 0, now: () => t, ...over,
  });
  return { view, at: (ms) => { t = ms; } };
}

/** A DCS track (shape of src/tracks.js): an aircraft at `pos`, `altFt` MSL, grid course `course`, `kt` ground speed. */
const trk = (pos, { altFt = 3000, course = HDG05, heading = course, kt = 150, id = 7 } = {}) => ({
  id, callsign: 'X', category: 1, coalition: 2, lat: pos.lat, lon: pos.lon, alt: altFt * M_PER_FT, course, heading,
  groundSpeed: kt * KT, verticalSpeed: 0,
});

test('finalNm: on the extended centreline, in front of the threshold and on course; else null (local)', () => {
  const { view } = viewWith();
  const fiveOut = move(THR05, HDG05 + 180, 5 * M_PER_NM);
  const t = view.trackOf(trk(fiveOut));
  assert.ok(Math.abs(t.finalNm('LTAG/05') - 5) < 0.01, `finalNm ${t.finalNm('LTAG/05')}`);
  assert.equal(t.finalNm('LTAG/23'), null, 'the other end: heading 180° off');
  assert.equal(view.trackOf(trk(fiveOut, { course: HDG05 + 31 })).finalNm('LTAG/05'), null, 'off course by more than 30°');
  assert.ok(Number.isFinite(view.trackOf(trk(fiveOut, { course: HDG05 + 29 })).finalNm('LTAG/05')), 'within 30° of the heading');
  const past = move(THR05, HDG05, 1 * M_PER_NM);
  assert.equal(view.trackOf(trk(past)).finalNm('LTAG/05'), null, 'beyond the threshold: not in front of it');
  const abeam = move(fiveOut, HDG05 + 90, 5 * M_PER_NM);
  assert.equal(view.trackOf(trk(abeam)).finalNm('LTAG/05'), null, 'abeam: outside the 30° cone of the centreline');
  assert.equal(t.finalNm('LTAG/99'), null, 'unknown end');
  assert.equal(t.fafNm('LTAG/05'), null, 'the fixture has no FAF distance (Q7)');
  assert.equal(t.fafNm('LTAG/99'), null);
});

test('the course is true: grid + convergence; no convergence known, no course (never a guess)', () => {
  const fiveOut = move(THR05, HDG05 + 180, 5 * M_PER_NM);
  const plus = viewWith({ convergenceAt: () => 2 }).view.trackOf(trk(fiveOut, { course: 359 }));
  assert.equal(plus.courseDeg, 1);
  const unknown = viewWith({ convergenceAt: () => null }).view.trackOf(trk(fiveOut));
  assert.equal(unknown.courseDeg, null);
  assert.equal(unknown.finalNm('LTAG/05'), null);
  assert.equal(unknown.onRunway(), null);
});

test('onRunway: within 75 m of the runway segment and within 30° of its heading (local)', () => {
  const { view } = viewWith();
  const ground = { altFt: ELEV_M / M_PER_FT, kt: 0 };
  assert.equal(view.trackOf(trk(MID, { ...ground, course: 0, heading: HDG05 })).onRunway(), 'LTAG/05', 'on the centreline, nose on 05');
  assert.equal(view.trackOf(trk(MID, { ...ground, heading: HDG05 + 180 })).onRunway(), 'LTAG/23');
  assert.equal(view.trackOf(trk(move(MID, HDG05 + 90, 50), ground)).onRunway(), 'LTAG/05', '50 m off the centreline');
  assert.equal(view.trackOf(trk(move(MID, HDG05 + 90, 100), ground)).onRunway(), null, '100 m off the centreline');
  assert.equal(view.trackOf(trk(MID, { ...ground, heading: HDG05 + 90 })).onRunway(), null, 'across the runway');
  assert.equal(view.trackOf(trk(move(THR23, HDG05, 500), ground)).onRunway(), null, 'past the far threshold');
  assert.equal(view.trackOf(trk(MID, { altFt: 2000, kt: 150 })).onRunway(), null, 'airborne over it is not on it');
});

test('turning: the course changed by more than 3° over the last 2 s; one sample is unknown (local)', () => {
  const { view, at } = viewWith();
  const p = move(THR05, HDG05 + 180, 10 * M_PER_NM);
  at(0);
  assert.equal(view.trackOf(trk(p, { course: 90 })).turning, null, 'first sample');
  at(1000);
  assert.equal(view.trackOf(trk(p, { course: 95 })).turning, true, '5° in 1 s');
  at(2000);
  assert.equal(view.trackOf(trk(p, { course: 95 })).turning, true, '5° in 2 s');
  at(3000);
  assert.equal(view.trackOf(trk(p, { course: 96 })).turning, false, '1° in 2 s');
  at(9000);
  assert.equal(view.trackOf(trk(p, { course: 180 })).turning, null, 'nothing within the last 2 s');
  at(10000);
  assert.equal(view.trackOf(trk(p, { course: 182 })).turning, false);
  at(11000);
  assert.equal(view.trackOf(trk(p, { course: 179, id: 8 })).turning, null, 'the memory is per track');
  at(11500);
  assert.equal(view.trackOf(trk(p, { course: 358, id: 9 })).turning, null);
  at(12000);
  assert.equal(view.trackOf(trk(p, { course: 2, id: 9 })).turning, true, 'across north: 4°');
  assert.equal(view.viewOf(9).turning, true, 'viewOf reads the last view without a sample');
  view.forget(9);
  assert.equal(view.viewOf(9), null);
  at(12500);
  assert.equal(view.trackOf(trk(p, { course: 10, id: 9 })).turning, null, 'forgotten: a first sample again');
});

test('inClassA: 18,000 ft MSL to and including FL600 (14 CFR 71.33)', () => {
  const { view } = viewWith();
  const p = move(THR05, 0, 50 * M_PER_NM);
  assert.equal(view.trackOf(trk(p, { altFt: 17900 })).inClassA, false);
  assert.equal(view.trackOf(trk(p, { altFt: 18000 })).inClassA, true);
  assert.equal(view.trackOf(trk(p, { altFt: 60000 })).inClassA, true);
  assert.equal(view.trackOf(trk(p, { altFt: 60100 })).inClassA, false);
  assert.equal(view.trackOf({ ...trk(p), alt: null }).inClassA, null, 'no altitude: unknown');
});

test('altFt, aglFt over the field (the footprint of instantPhase), airborne, speed and code', () => {
  const { view } = viewWith();
  const over = view.trackOf(trk(MID, { altFt: ELEV_M / M_PER_FT + 1000 }));
  assert.ok(Math.abs(over.altFt - (ELEV_M / M_PER_FT + 1000)) < 1e-6);
  assert.ok(Math.abs(over.aglFt - 1000) < 1e-6, `aglFt ${over.aglFt}`);
  assert.equal(over.airborne, true);
  assert.ok(Math.abs(over.groundSpeedKt - 150) < 1e-6);
  assert.equal(over.code, '4621');
  assert.equal(over.highAltApproach, null, 'no data yet');
  assert.equal(over.belowMissedAlt, null, 'no data yet');
  assert.equal(over.lat, MID.lat);
  assert.equal(over.lon, MID.lon);
  const far = view.trackOf(trk(move(MID, 0, 20 * M_PER_NM), { altFt: 5000 }));
  assert.equal(far.aglFt, null, 'beyond every footprint the height above ground is unknown');
  assert.equal(far.airborne, true, 'speed alone decides there');
  const parked = view.trackOf(trk(MID, { altFt: ELEV_M / M_PER_FT, kt: 0 }));
  assert.equal(parked.airborne, false, 'on the ground');
  const slow = view.trackOf(trk(move(MID, 0, 20 * M_PER_NM), { altFt: 5000, kt: 20 }));
  assert.equal(slow.airborne, null, 'UNKNOWN proves nothing');
  const silent = viewWith({ transponders: { transponderOf: () => null } }).view.trackOf(trk(MID));
  assert.equal(silent.code, null, 'no transponder on');
  assert.equal(view.trackOf(null), null);
});

test('passed(fix): the fix behind the course and within 1 NM (local)', () => {
  const { view } = viewWith();
  const fix = INDEX.navPoints.get('KEMER');
  const beyond = move(fix, 90, 0.5 * M_PER_NM);
  assert.equal(view.trackOf(trk(beyond, { course: 90 })).passed('KEMER'), true);
  assert.equal(view.trackOf(trk(beyond, { course: 270 })).passed('KEMER'), false, 'ahead');
  assert.equal(view.trackOf(trk(move(fix, 90, 2 * M_PER_NM), { course: 90 })).passed('KEMER'), false, 'more than 1 NM');
  assert.equal(view.trackOf(trk(beyond, { course: 90 })).passed('NOWHERE'), false, 'unknown fix');
  assert.equal(viewWith({ pointIndex: () => null }).view.trackOf(trk(beyond, { course: 90 })).passed('KEMER'), false);
});

test('inSurfaceArea: a Class B, C, D or E area that begins at the surface (P/CG SURFACE AREA)', () => {
  const p = move(THR05, 0, 2 * M_PER_NM);
  const area = (airspaceId, airspaceClass, extra = {}) => ({ airspaceId, name: airspaceId, facilityId: 'INCIRLIK',
    positionIds: ['LC'], airspaceClass, vfrService: null, fallback: false, ...extra });
  const defs = [{ airspaceId: 'CZ', altLowerFt: null }, { airspaceId: 'E700', altLowerFt: 700 }, { airspaceId: 'RAPCON', altLowerFt: null }];
  const asked = [];
  const at = (answer) => viewWith({ airspaces: airspacesOf((pt) => { asked.push(pt); return answer; }, defs) }).view.trackOf(trk(p));
  assert.equal(at(area('CZ', 'D')).inSurfaceArea, true);
  assert.deepEqual(asked[0], { lat: p.lat, lon: p.lon, altFt: 3000 });
  assert.equal(at(area('E700', 'E')).inSurfaceArea, false, 'Class E with a floor above the surface');
  assert.equal(at(area('RAPCON', null)).inSurfaceArea, false, 'unclassified');
  assert.equal(at(area(null, null, { fallback: true })).inSurfaceArea, false, 'the fallback is no area');
  assert.equal(at(null).inSurfaceArea, false, 'nobody\'s airspace');
  const noAlt = viewWith({ airspaces: airspacesOf(() => area('CZ', 'D'), defs) }).view.trackOf({ ...trk(p), alt: null });
  assert.equal(noAlt.inSurfaceArea, null, 'no altitude: cannot be judged');
});

test('deps are required (a programming error, not a default)', () => {
  assert.throws(() => createTrackView({}), /createTrackView: /);
});
