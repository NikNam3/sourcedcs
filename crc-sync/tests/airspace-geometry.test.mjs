import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { msl, agl, IR107 } from './helpers/airspaces.mjs';
const require = createRequire(import.meta.url);
const { insideOutline, legsHolding } = require('../src/airspace/geometry/containment.js');
const { areaAt } = require('../src/airspace/geometry/jurisdiction.js');
const { buildPointIndex } = require('../src/airspace/geometry/point-index.js');
const { fixAt } = require('../src/flight-runtime/track-geometry.js');

const polygon = (points) => ({ source: 'POLYGON', points });
const BOX = polygon([[36, 35], [36, 36], [37, 36], [37, 35]]);
const CIRCLE = { source: 'CIRCLE', centre: { lat: 37, lon: 35 }, radiusNm: 5, cut: null };

test('a polygon: inside, outside, a vertex and an edge count as inside', () => {
  assert.equal(insideOutline(BOX, [36.5, 35.5]), true);
  assert.equal(insideOutline(BOX, [38, 35.5]), false);
  assert.equal(insideOutline(BOX, [36, 35]), true, 'a vertex');
  assert.equal(insideOutline(BOX, [36, 35.5]), true, 'an edge');
  assert.equal(insideOutline(BOX, [35.99, 35.5]), false, 'just beyond the edge');
});

test('a circle: its edge is in it; a cut removes what lies left of its line', () => {
  assert.equal(insideOutline(CIRCLE, [37 + 5 / 60, 35]), true);
  assert.equal(insideOutline(CIRCLE, [37 + 5.01 / 60, 35]), false);
  const cut = { ...CIRCLE, cut: { from: [37, 34], to: [37, 36] } };          // eastbound: north of it is left
  assert.equal(insideOutline(cut, [37.03, 35]), false);
  assert.equal(insideOutline(cut, [37, 35]), true, 'the line itself');
  assert.equal(insideOutline(cut, [36.97, 35]), true);
});

test('no outline is unknown, never a guess', () => {
  assert.equal(insideOutline(null, [36.5, 35.5]), null);
  assert.equal(insideOutline(polygon([[0, 0], [1, 1]]), [0, 0]), null);
});

test('a route holds a point on each leg within half its width, the exit fix being no leg', () => {
  const names = (lat, lon) => legsHolding(IR107, [lat, lon]).map(l => l.fix.name);
  assert.deepEqual(names(36.87, 33.875), ['ALFA']);
  assert.deepEqual(names(37.42, 35.2), ['CHARL']);
  assert.deepEqual(names(37.42 + 2.9 / 60, 35.2), ['CHARL'], 'the default width of 6 NM');
  assert.deepEqual(names(37.42 + 3.1 / 60, 35.2), []);
  assert.deepEqual(names(37.42, 35.7), [], 'beyond the exit fix');
  assert.deepEqual(names(37.22, 34.6), [], '4 NM wide between BRAVO and CHARL: this point is 2.3 NM off');
});

const zone = (airspaceId, over) => ({ airspaceId, kind: 'JURISDICTION', geometry: BOX, floor: null, ceiling: null, excludes: [], ...over });
const idAt = (areas, altFt, groundFt) => areaAt(areas, { lat: 36.5, lon: 35.5, altFt }, groundFt)?.airspaceId ?? null;

test('an excluded area is cut out at its real height over the ground', () => {
  const areas = [zone('LOW', { ceiling: agl(1000) }), zone('TOP', { excludes: ['LOW'] })];
  assert.equal(idAt(areas, 1800, 900), 'LOW');
  assert.equal(idAt(areas, 2000, 900), 'TOP');
  assert.equal(idAt(areas, 2000, null), 'TOP');
  assert.equal(idAt(areas, 900, null), 'LOW', 'unknown ground is sea level');
  assert.equal(idAt([zone('LOW', { ceiling: msl(3000) })], 3000, 0), 'LOW', 'an edge is in it');
  assert.equal(idAt([zone('LOW', { ceiling: msl(3000) })], 3001, 0), null);
});

test('on a shared edge the first by id answers; other kinds are nobody\'s jurisdiction', () => {
  assert.equal(idAt([zone('ZULU'), zone('ALFA')], 100, 0), 'ALFA');
  assert.equal(idAt([{ ...zone('MOAE'), kind: 'AREA' }], 100, 0), null);
});

test('the point index: nav points, airports by ICAO and the fixes of the routes, the first of a name', () => {
  const mission = { waypoints: [{ name: 'west1', lat: 36.5, lon: 34 }, { name: 'WEST1', lat: 1, lon: 1 }], airports: [{ icao: 'LTAG', lat: 37, lon: 35.4 }, { icao: null, lat: 0, lon: 0 }] };
  const index = buildPointIndex(mission, [{ name: 'alfa', lat: 36.72, lon: 33.45 }, { name: 'ALFA', lat: 0, lon: 0 }, { name: 'BAD' }]);
  assert.deepEqual([...index.navPoints], [['WEST1', { lat: 36.5, lon: 34 }]]);
  assert.deepEqual([...index.airports], [['LTAG', { lat: 37, lon: 35.4 }]]);
  assert.deepEqual([...index.routeFixes], [['ALFA', { lat: 36.72, lon: 33.45 }]]);
  assert.deepEqual([...buildPointIndex(null, []).navPoints], []);
});

// docs/adr/0193: the published points of the AIRAC cycle, behind the mission and the squadron routes. Invented places.
const QQAAA = { name: 'QQAAA', lat: 37.5, lon: 35.25, boundary: true };

test('a name in both lists is the mission\'s point, and is not in `published`', () => {
  const index = buildPointIndex({ waypoints: [{ name: 'manaz', lat: 36, lon: 34 }] }, [], [{ ...QQAAA, name: 'MANAZ' }, QQAAA]);
  assert.deepEqual([...index.published], [['QQAAA', { lat: 37.5, lon: 35.25, boundary: true, navaid: null }]]);
  assert.deepEqual(fixAt(index, 'Manaz'), { lat: 36, lon: 34 });
});

test('a squadron route fix gives a published name its place', () => {
  const index = buildPointIndex(null, [{ name: 'qqaaa', lat: 36.72, lon: 33.45 }], [QQAAA]);
  assert.deepEqual(index.published.get('QQAAA'), { lat: 36.72, lon: 33.45, boundary: true, navaid: null });
  assert.deepEqual(fixAt(index, 'QQAAA'), { lat: 36.72, lon: 33.45 });
});

test('fixAt finds a name only the published list has, in any letter case', () => {
  const index = buildPointIndex({ waypoints: [] }, [], [QQAAA]);
  for (const name of ['QQAAA', 'qqaaa', ' QqAaA ']) assert.equal(fixAt(index, name)?.lat, 37.5, name);
  assert.equal(fixAt(index, 'QQBBB'), null);
  assert.equal(fixAt(buildPointIndex(null, []), 'QQAAA'), null);
});

test('more than 1 NM apart is reported once', () => {
  const off = (nm) => [{ name: 'qqaaa', lat: 37.5 + nm / 60, lon: 35.25 }];
  const twice = { waypoints: [...off(1.2), ...off(1.2)] };
  const [apart, ...more] = buildPointIndex(twice, [], [QQAAA]).apart;
  assert.deepEqual(more, []);
  assert.deepEqual({ ...apart, nm: Number(apart.nm.toFixed(1)) }, { name: 'QQAAA', nm: 1.2 });
  assert.deepEqual(buildPointIndex({ waypoints: off(0.8) }, [], [QQAAA]).apart, []);
});
