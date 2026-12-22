// U-SCOPE-SMALL (live test 2026-10-20): Settings → Declutter's "DCS drawings" and "Airport surface" switches, and the
// airport surface layers of the scope style.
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

async function drawingsWith(drawingsEnabled) {
  const g = freshGraph();
  const { settings } = await g.import('settings.js');
  const picture = await g.import('picture.js');
  const { buildDrawings } = await g.import('geojson.js');
  if (drawingsEnabled !== undefined) settings.drawingsEnabled = drawingsEnabled;
  picture.setMissionData({ drawings: DRAWINGS });
  return buildDrawings();
}

test('the drawings and airport surface switches are on by default, in the Declutter tab with the text marks', async () => {
  const { settings } = await freshGraph().import('settings.js');
  assert.equal(settings.drawingsEnabled, true);
  assert.equal(settings.airportSurface, true);
  assert.equal(settings.textMarksEnabled, false);
  const html = fs.readFileSync(path.join(CLIENT_JS, '../index.html'), 'utf8');
  const declutter = html.slice(html.indexOf('id="stab-radar"'), html.indexOf('id="stab-tools"'));
  for (const id of ['set-drawings', 'set-text-marks', 'set-airport-surface']) assert.match(declutter, new RegExp(`id="${id}"`));
  assert.equal(html.match(/id="set-text-marks"/g).length, 1);
});

test('drawings on: every shape is drawn; a text box is not a shape', async () => {
  const fc = await drawingsWith(undefined);
  assert.deepEqual(fc.features.map(f => f.geometry.type), ['Polygon', 'LineString', 'Polygon']);
});

test('drawings off: no shape is drawn', async () => {
  assert.deepEqual((await drawingsWith(false)).features, []);
});

test('airport surface: shown when on and a surface Position is held, on any background (H162); off or not held hides it', async () => {
  const { airportSurfaceVisibility } = await freshGraph().import('airport-surface.js');
  assert.equal(airportSurfaceVisibility({ enabled: true, held: true }), 'visible');
  assert.equal(airportSurfaceVisibility({ enabled: undefined, held: true }), 'visible');
  assert.equal(airportSurfaceVisibility({ enabled: false, held: true }), 'none');
  assert.equal(airportSurfaceVisibility({ enabled: true, held: false }), 'none');
});

test('the scope style has every surface layer on the aeroway source-layer; the runway lines are not one of them', async () => {
  const { AIRPORT_SURFACE_LAYERS } = await freshGraph().import('airport-surface.js');
  const style = JSON.parse(fs.readFileSync(path.join(CLIENT_JS, '../crc-desktop-scope-style.json'), 'utf8'));
  const byId = new Map(style.layers.map(l => [l.id, l]));
  assert.equal(byId.size, style.layers.length, 'layer ids are unique');
  for (const id of AIRPORT_SURFACE_LAYERS) {
    assert.ok(byId.has(id), id);
    assert.equal(byId.get(id)['source-layer'], 'aeroway', id);
    assert.notEqual((byId.get(id).layout || {}).visibility, 'none', `${id} starts visible: the switch is on by default`);
  }
  assert.ok(!AIRPORT_SURFACE_LAYERS.includes('Aeroway'));
  assert.deepEqual(byId.get('Aeroway').filter, ['all', ['==', '$type', 'LineString'], ['==', 'class', 'runway']]);
  // Pavement, then the taxiway and runway lines, then their names, all below the place names.
  const order = ['Airport zone', 'Airport pavement', 'Taxiway', 'Aeroway', 'Runway designators', 'Taxiway labels', 'Country labels'];
  const at = order.map(id => style.layers.findIndex(l => l.id === id));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
});
