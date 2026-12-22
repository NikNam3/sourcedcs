// Where the DCS map ends (src/traffic/map-edge.js) by the theater's SOT record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SYRIA, dcsToLatLon, pointsInsideEdges } from './helpers/dcs-tm.mjs';

const require = createRequire(import.meta.url);
const { insideMapNm } = require('../src/traffic/map-edge.js');
const { toMap } = require('../src/transverse-mercator.js');

test('a place goes onto the map and back within a metre', () => {
  for (const [x, z] of [[0, 0], [299000, 579000], [-319000, -579000], [120000, -400000]]) {
    const [lat, lon] = dcsToLatLon(SYRIA.tm, x, z);
    const back = toMap(SYRIA.tm, lat, lon);
    assert.ok(Math.hypot(back.x - x, back.z - z) < 1, JSON.stringify([x, z, back]));
  }
});

test('NM inside the nearest edge, below 0 outside', () => {
  for (const p of pointsInsideEdges(SYRIA, 5 * 1852, 60000)) assert.ok(Math.abs(insideMapNm(SYRIA, p) - 5) < 0.01, JSON.stringify(p));
  const [lat, lon] = dcsToLatLon(SYRIA.tm, 0, SYRIA.terrainExtent.zMin - 1852);
  assert.ok(Math.abs(insideMapNm(SYRIA, { lat, lon }) + 1) < 0.01);
});

test('no extent, no projection, no theater: nowhere is inside', () => {
  for (const theater of [null, {}, { tm: SYRIA.tm }, { terrainExtent: SYRIA.terrainExtent }]) {
    assert.equal(insideMapNm(theater, { lat: 35, lon: 36 }), -Infinity);
  }
});
