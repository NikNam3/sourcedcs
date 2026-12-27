import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* LA as an alert kind (STATE-MODEL-PLAN-S4-ALERTS Tasks 15, 16): the APM on LTAG's ILS finals (the shipped file's
 * glidepaths), the general monitor elsewhere, the per-track inhibit, OFF without terrain. */

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { createLowAltitudeKind } = require('../src/alerts/low-altitude-kind.js');

const directory = createDirectory([{ config: require('../config/efsp-facility-incirlik.json') }]);
const T05 = { lat: 36.99382, lon: 35.41255 };
const H = 52.7 * Math.PI / 180;
const before05 = (nm) => ({ lat: T05.lat - nm * (1 / 60) * Math.cos(H), lon: T05.lon - nm * (1 / 60) * Math.sin(H) / Math.cos(37 * Math.PI / 180) });
const GP_FT = (nm) => 50 + nm * 6076.12 * Math.tan(3 * Math.PI / 180);
const FIELD_M = 50;
const terrain = (grid = {}) => ({ grid, elevationAt: () => FIELD_M });
const CFG = { lowAltitude: { lookAheadSec: 30, stepSec: 10, radiusNm: 1, marginFt: 500 }, approachPath: { fromNm: 10, toNm: 1, belowDeg: 0.75 } };
const FLIGHT = { id: 'f1', callsign: 'VIPER11', facts: { surface: { state: 'AIRBORNE', values: {} }, lateral: { state: 'ROUTE', values: {} } } };
const track = (pos, altFt, course = 52.7) => ({ id: 9, category: 1, ...pos, alt: altFt * 0.3048, course, groundSpeed: 70, verticalSpeed: 0, _modeC: altFt });

function find(t, { store = terrain(), flight = FLIGHT, kind } = {}) {
  const k = kind ?? createLowAltitudeKind({ terrainStore: store, directory, flightOfTrack: () => flight, modeCFt: (x) => x._modeC,
    missionData: () => ({ airports: [] }), convergenceAt: () => 0, config: CFG });
  return k.find([t]).map(r => r.alert);
}

test('the APM: 500 ft under LTAG 05\'s ILS at 5 NM alerts; on it, none', () => {
  const [a] = find(track(before05(5), FIELD_M / 0.3048 + GP_FT(5) - 500));
  assert.deepEqual([a.kind, a.apm, a.end, a.tracks, a.flights], ['LA', true, 'LTAG/05', ['9'], ['f1']]);
  assert.deepEqual(find(track(before05(5), FIELD_M / 0.3048 + GP_FT(5))), []);
});

test('the general monitor away from the runway: below the floor alerts, above it none', () => {
  const away = { lat: 37.3, lon: 35.9 };
  const [a] = find(track(away, 400, 0));
  assert.deepEqual([a.kind, a.apm ?? false], ['LA', false]);
  assert.deepEqual(find(track(away, 3000, 0)), []);
});

test('the per-track inhibit; no terrain cache: LA is off', () => {
  const kind = createLowAltitudeKind({ terrainStore: terrain(), directory, flightOfTrack: () => FLIGHT, modeCFt: (x) => x._modeC,
    missionData: () => ({ airports: [] }), convergenceAt: () => 0, config: CFG });
  kind.inhibitTrack('9', true);
  assert.deepEqual(find(track({ lat: 37.3, lon: 35.9 }, 400, 0), { kind }), []);
  const off = createLowAltitudeKind({ terrainStore: terrain(null), directory, flightOfTrack: () => FLIGHT, modeCFt: (x) => x._modeC,
    missionData: () => ({ airports: [] }), convergenceAt: () => 0, config: CFG });
  assert.equal(off.off(), true);
  assert.deepEqual(find(track({ lat: 37.3, lon: 35.9 }, 400, 0), { kind: off }), []);
});

test('review: a departure climbing out past the far threshold is inside the airport\'s inhibit area, no LA', () => {
  const T23 = { lat: 37.01027, lon: 35.43963 };
  const past23 = { lat: T23.lat + 0.5 * (1 / 60) * Math.cos(H), lon: T23.lon + 0.5 * (1 / 60) * Math.sin(H) / Math.cos(37 * Math.PI / 180) };
  assert.deepEqual(find(track(past23, FIELD_M / 0.3048 + 300)), []);
});

test('a VFR flight raises none, on final or away from it, until its controller switches it on (5-14-7 a); IFR again, it does', () => {
  let rules = 'VFR';
  const flightOfTrack = () => ({ ...FLIGHT, facts: { ...FLIGHT.facts, rules: { state: rules, values: {} } } });
  const kind = createLowAltitudeKind({ terrainStore: terrain(), directory, flightOfTrack, modeCFt: (x) => x._modeC,
    missionData: () => ({ airports: [] }), convergenceAt: () => 0, config: CFG });
  const away = track({ lat: 37.3, lon: 35.9 }, 400, 0), low = track(before05(5), FIELD_M / 0.3048 + GP_FT(5) - 500);
  assert.deepEqual([find(away, { kind }), find(low, { kind })], [[], []]);
  assert.deepEqual(kind.inhibitedTracks(), ['9'], 'said to the client, which offers LA ON');
  kind.inhibitTrack('9', false);
  assert.equal(find(away, { kind }).length, 1, 'the pilot asked for it');
  assert.deepEqual(kind.inhibitedTracks(), []);
  kind.forget(new Set());
  assert.deepEqual(find(away, { kind }), [], 'another track of that id starts afresh');
  rules = 'IFR';
  assert.equal(find(away, { kind }).length, 1, 'a pop-up clearance');
});

test('at a ship: low where she allows it is no alert', () => {
  const low = track({ lat: 37.3, lon: 35.9 }, 400, 0);
  const at = (isLowAtShip) => find(low, { kind: createLowAltitudeKind({ terrainStore: terrain(), directory, flightOfTrack: () => FLIGHT, modeCFt: (x) => x._modeC,
    missionData: () => ({ airports: [] }), convergenceAt: () => 0, config: CFG, isLowAtShip }) }).length;
  assert.deepEqual([at(() => false), at((id) => id === 9)], [1, 0]);
});

test('the APM begins at the published final approach fix: level before it at the altitude of the chart is no LA', () => {
  const kindOf = (procedureOf) => createLowAltitudeKind({ terrainStore: terrain(), directory, procedureOf, flightOfTrack: () => FLIGHT, modeCFt: (x) => x._modeC,
    missionData: () => ({ airports: [] }), convergenceAt: () => 0, config: CFG });
  const level = (nm) => track(before05(nm), FIELD_M / 0.3048 + 2100);
  const charted = kindOf((type, end) => (type === 'ILS' && end === 'LTAG/05' ? { fafNm: 6.4 } : null));
  assert.equal(find(level(8.6), { kind: kindOf(() => null) }).length, 1, 'no chart: from 10 NM');
  assert.deepEqual(find(level(8.6), { kind: charted }), []);
  assert.equal(find(track(before05(5), FIELD_M / 0.3048 + GP_FT(5) - 500), { kind: charted }).length, 1, 'inside it as before');
});
