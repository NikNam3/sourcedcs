/* The minimum altitudes on the radar maps (maps/radar-minimums.js, crc-sync docs/adr/0209). The charts are invented. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { minimumFeatures } from '../app/public/js/maps/radar-minimums.js';

const sector = (west, altitudeFt, type = 'MVA') => ({ type: 'Feature', properties: { type, name: null, altitudeFt, labelAt: [west + 0.5, 0.5] },
  geometry: { type: 'Polygon', coordinates: [[[west, 0], [west + 1, 0], [west + 1, 1], [west, 1], [west, 0]]] } });
const HERE = [sector(0, 2200), sector(1, 14400)], ELSEWHERE = [sector(20, 9000)], CENTER = [sector(0, 11000, 'MIA')];
const CHARTS = [HERE, ELSEWHERE, CENTER];
const numbers = (fc) => fc.features.filter(f => f.geometry.type === 'Point').map(f => f.properties.text);

test('an Approach map draws the charts one of its radars stands in, in hundreds of feet', () => {
  const drawn = minimumFeatures(CHARTS, 'APPROACH', [{ lon: 1.5, lat: 0.5 }]);
  assert.deepEqual(numbers(drawn), ['22', '144']);
  assert.deepEqual(drawn.features.at(-1).geometry.coordinates, [1.5, 0.5]);
  assert.equal(drawn.features[0].geometry.coordinates.length, 7, 'the edge two sectors share is there once');
  assert.deepEqual(numbers(minimumFeatures(CHARTS, 'APPROACH', [{ lon: 1.5, lat: 0.5 }, { lon: 20.5, lat: 0.5 }])), ['22', '144', '90'], 'two approaches held');
});

test('no radar of the map in a chart: nothing; a Center map has the Center minimums only, whatever its radars', () => {
  assert.deepEqual(minimumFeatures(CHARTS, 'APPROACH', []).features, []);
  assert.deepEqual(minimumFeatures(CHARTS, 'APPROACH', [{ lon: 9, lat: 9 }]).features, []);
  assert.deepEqual(numbers(minimumFeatures(CHARTS, 'CENTER', [])), ['110']);
});
