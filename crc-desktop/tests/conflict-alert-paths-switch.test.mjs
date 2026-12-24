// A conflict alert's predicted paths and closest-point line, on the maps whose switch `conflict` is on. The alert itself is the data
// block's CA, which no switch hides (dark cockpit).
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';

const CONFLICT = {
  id: 'ca1', kind: 'CA', a: '1', b: '2', tracks: ['1', '2'], aCallsign: 'VIPER11', bCallsign: 'COLT21', timeToCpaSec: 75, minNm: 1.2, vertFt: 400,
  aAt: { lat: 37.1, lon: 35.1 }, bAt: { lat: 37.11, lon: 35.11 },
};

test('both paths and the line between the closest points are drawn', async () => {
  const g = freshGraph();
  const picture = await g.import('picture.js'), alerts = await g.import('panels/efsp/alerts-state.js');
  const { buildConflictAlertOverlay } = await g.import('geojson.js');
  picture.tracks.set('1', { id: '1', lat: 37.0, lon: 35.0 });
  picture.tracks.set('2', { id: '2', lat: 37.2, lon: 35.2 });
  alerts.applyEfspAlerts({ alerts: [CONFLICT] });
  assert.deepEqual(buildConflictAlertOverlay().features.map(f => f.properties.kind), ['path', 'path', 'cpa-line']);
});

test('the switch is on for every map with airspace, and a Ground map has none', async () => {
  const { MAP_TYPES } = await freshGraph().import('maps/map-types.js');
  assert.deepEqual(Object.fromEntries(Object.entries(MAP_TYPES).map(([type, { defaults }]) => [type, defaults.conflict])), { TACTICAL: true, CENTER: true, APPROACH: true, GROUND: undefined });
});
