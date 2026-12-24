'use strict';

// ATPA's cones on the map (STATE-MODEL-PLAN-S4-ALERTS Task 20): atpa-display.js's features, kept current with the
// alerts and the picture.

import { atpaFeatures } from './atpa-display.js';
import { ATC_PALETTES } from './atc-scope.js';
import { alertsOfKind, isAlertSuppressed } from './panels/efsp/alerts-state.js';
import { onEfspChanged } from './panels/efsp/efsp-change-bus.js';
import { tracks } from './picture.js';
import { setSourceData } from './maps/views.js';

/** Adds the source and its layers to a map (map-setup.js, at load). */
export function addAtpaLayer(map) {
  map.addSource('atpa-cones', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'atpa-cones', type: 'line', source: 'atpa-cones', paint: { 'line-width': 1.5, 'line-color': ['get', 'color'] } });
}

onEfspChanged(['alerts', 'map'], () => {
  const posOf = (id) => { const t = tracks.get(String(id)); return t ? { lat: t.lat, lon: t.lon } : null; };
  const alerts = alertsOfKind('ATPA').map(a => ({ ...a, suppressed: isAlertSuppressed(a) }));
  setSourceData('atpa-cones', atpaFeatures(alerts, posOf, ATC_PALETTES.MAP));
});
