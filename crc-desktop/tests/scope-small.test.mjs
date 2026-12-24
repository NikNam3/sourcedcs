// U-SCOPE-SMALL (live test 2026-10-20): the mission's drawings, and the airport surface layers of the scope style.
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { freshGraph, CLIENT_JS } from './helpers/fresh-graph.mjs';

const poly = (name, pts, extra = {}) => ({ primitiveType: 'Polygon', polygonMode: 'free', closed: true, name, layerName: 'Common', points: pts.map(([lat, lon]) => ({ lat, lon })), ...extra });
const DRAWINGS = [
  poly('BOX', [[36, 35], [36, 36], [37, 36], [37, 35]]),
  { primitiveType: 'TextBox', text: 'hello', lat: 36, lon: 35, name: 'LABEL', layerName: 'Author' },
  { primitiveType: 'Polyline', polygonMode: '', closed: false, name: 'LINE', layerName: 'Blue', points: [{ lat: 36, lon: 35 }, { lat: 37, lon: 36 }] },
  { primitiveType: 'Polygon', polygonMode: 'circle', lat: 36.5, lon: 35.5, radius: 10000, name: 'RING', layerName: 'Red' },
];

test('every shape is drawn; a text box is not a shape', async () => {
  const g = freshGraph();
  (await g.import('picture.js')).setMissionData({ drawings: DRAWINGS });
  const { buildDrawings, buildTextMarks } = await g.import('geojson.js');
  assert.deepEqual(buildDrawings().features.map(f => f.geometry.type), ['Polygon', 'LineString', 'Polygon']);
  assert.deepEqual(buildTextMarks().features.map(f => f.properties.text), ['hello']);
});

test('the scope style has every surface layer on the aeroway source-layer; the runway lines are not one of them', async () => {
  const { AIRPORT_SURFACE_LAYERS } = await freshGraph().import('airport-surface.js');
  const style = JSON.parse(fs.readFileSync(path.join(CLIENT_JS, '../crc-desktop-scope-style.json'), 'utf8'));
  const byId = new Map(style.layers.map(l => [l.id, l]));
  assert.equal(byId.size, style.layers.length, 'layer ids are unique');
  for (const id of AIRPORT_SURFACE_LAYERS) {
    assert.ok(byId.has(id), id);
    assert.equal(byId.get(id)['source-layer'], 'aeroway', id);
    assert.notEqual((byId.get(id).layout || {}).visibility, 'none', `${id} starts visible`);
  }
  assert.ok(!AIRPORT_SURFACE_LAYERS.includes('Aeroway'));
  assert.deepEqual(byId.get('Aeroway').filter, ['all', ['==', '$type', 'LineString'], ['==', 'class', 'runway']]);
  // Pavement, then the taxiway and runway lines, then their names, all below the place names.
  const order = ['Airport zone', 'Airport pavement', 'Taxiway', 'Aeroway', 'Runway designators', 'Taxiway labels', 'Country labels'];
  const at = order.map(id => style.layers.findIndex(l => l.id === id));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
});
