/* Where the names stand on a Ground map (maps/ground-names.js): in the middle of the taxiway or the apron, at every zoom, however the
 * basemap's tiles cut it. The lengths are Incirlik's taxiway C, which stood at 88 % of its length between zoom 13 and 14. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { groundNames, piecesOf } from '../app/public/js/maps/ground-names.js';

const Z = 14, X = 9804, Y = 6377; // the tile edge that runs through Incirlik
const lonAt = (x) => (x / 2 ** Z) * 360 - 180, latAt = (y) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** Z))) * 180 / Math.PI;
/** Points in tiles from the edge's corner, so 0.1 is 195 m. */
const p = ([x, y]) => [lonAt(X + x), latAt(Y + y)];
const feature = (cls, ref, type, points, tile) => ({ properties: { class: cls, ref }, geometry: { type, coordinates: type === 'Polygon' ? [points.map(p)] : points.map(p) }, tile: { z: Z, x: tile, y: Y } });
const taxiway = (ref, points, tile = X) => feature('taxiway', ref, 'LineString', points, tile);
const M_PER_PX = { 13: 7.63, 14: 3.81, 15: 1.91, 16: 0.95, 17: 0.48 };
/** The names' places, in tiles from the corner. */
const places = (features, zoom) => groundNames(piecesOf(features), M_PER_PX[zoom]).features
  .map(f => [f.properties.name, (f.geometry.coordinates[0] + 180) / 360 * 2 ** Z - X, (f.geometry.coordinates[1])]);
const near = (a, b, by = 0.002) => assert.ok(Math.abs(a - b) < by, `${a} is not about ${b}`);

test('a short taxiway has its name in its middle at every zoom', () => {
  for (const zoom of [13, 14, 15, 16]) {
    const [[name, x], ...more] = places([taxiway('C', [[0.2, 0.1], [0.31, 0.1]])], zoom);
    assert.deepEqual([name, more], ['C', []]);
    near(x, 0.255);
  }
});

test('a long one has several, evenly, and one too short for its name none', () => {
  const long = places([taxiway('N', [[0.1, 0.1], [0.5, 0.1], [0.9, 0.1]])], 15).map(([, x]) => x);
  assert.equal(long.length, 3);
  near(long[0], 0.1 + 0.8 / 6); near(long[1], 0.5); near(long[2], 0.9 - 0.8 / 6);
  assert.deepEqual(places([taxiway('Golf Loop', [[0.2, 0.1], [0.21, 0.1]])], 13), []);
});

test('a taxiway cut by a tile edge, and drawn in two parts, is one: what both tiles hold counts once', () => {
  const west = taxiway('C', [[-0.1, 0.1], [0.008, 0.1]], X - 1), east = taxiway('C', [[-0.008, 0.1], [0.04, 0.1]]), rest = taxiway('C', [[0.1, 0.1], [0.04, 0.1]]);
  const found = places([west, rest, east], 14);
  assert.equal(found.length, 1);
  near(found[0][1], 0);
});

const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
test('an apron cut by a tile edge has one name, in the middle of the whole', () => {
  const cut = [feature('apron', 'Alpha', 'Polygon', box(-0.1, 0.1, 0.008, 0.2), X - 1), feature('apron', 'Alpha', 'Polygon', box(-0.008, 0.1, 0.02, 0.2), X)];
  const found = places(cut, 14);
  assert.equal(found.length, 1);
  near(found[0][1], -0.04);
  near(found[0][2], latAt(Y + 0.15), 1e-4);
});

test('a name stays on a bent apron, and two aprons of one name keep one each', () => {
  const bent = [[0.1, 0.1], [0.2, 0.1], [0.2, 0.11], [0.11, 0.11], [0.11, 0.2], [0.1, 0.2], [0.1, 0.1]];
  const [[, x, lat]] = places([feature('apron', 'L', 'Polygon', bent, X)], 14);
  assert.ok(x >= 0.1 && x <= 0.11 && lat < latAt(Y + 0.11) && lat > latAt(Y + 0.2), `${x} ${lat}`);
  assert.equal(places([feature('apron', '1', 'Polygon', box(0.1, 0.1, 0.2, 0.2), X), feature('apron', '1', 'Polygon', box(0.15, 0.25, 0.2, 0.3), X)], 14).length, 2);
});

test('gates, runways and what has no name are left out', () => {
  assert.deepEqual(piecesOf([taxiway(undefined, [[0.1, 0.1], [0.2, 0.1]]), feature('runway', '05/23', 'LineString', [[0.1, 0.1], [0.2, 0.1]], X), feature('gate', '4', 'Point', [[0.1, 0.1]], X)]), []);
});
