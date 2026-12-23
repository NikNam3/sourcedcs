'use strict';

// The published points on the scope map (crc-sync docs/adr/0193): the mission points' triangle, font and colour, so a point
// looks the same wherever it comes from. A boundary point has its name at every zoom, the others from closer in. The layer
// menu's Points switch shows them (airspace-layer.js).

import { readyViews, setSourceData } from './maps/views.js';
import { publishedPoints, publishedPointsGeoJson } from './published-points.js';

const SOURCE = 'published-points';
const NAMES_FROM_ZOOM = 7;
/** The name layers, for the text size and the navpoint colour (geojson.js applyScale, map-style.js applyColors). */
export const PUBLISHED_NAME_LAYERS = ['pubpt-names', 'pubpt-names-boundary'];
const LAYERS = ['pubpt-icons', ...PUBLISHED_NAME_LAYERS];

const nameLayer = (id, filter, more = {}) => ({
  id, type: 'symbol', source: SOURCE, filter, ...more,
  layout: { visibility: 'none', 'text-field': ['get', 'name'], 'text-font': ['Roboto Regular', 'Noto Sans Regular'], 'text-size': 9,
    'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-allow-overlap': false, 'text-ignore-placement': false },
  paint: { 'text-color': '#3a5a3a', 'text-opacity': 0.9 },
});

/** One registration line in map-layers-overlays.js. A later layer's name is placed first: a boundary point's before the others'. */
export function registerPublishedPointLayers(map) {
  map.addSource(SOURCE, { type: 'geojson', data: publishedPointsGeoJson([]) });
  map.addLayer({ id: 'pubpt-icons', type: 'symbol', source: SOURCE,
    layout: { visibility: 'none', 'icon-image': 'navpt', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': 0.85 } });
  map.addLayer(nameLayer('pubpt-names', ['!', ['get', 'boundary']], { minzoom: NAMES_FROM_ZOOM }));
  map.addLayer(nameLayer('pubpt-names-boundary', ['get', 'boundary']));
}

/** Redraw from the last frame. */
export function refreshPublishedPoints() {
  setSourceData(SOURCE, publishedPointsGeoJson(publishedPoints()));
}

export function showPublishedPoints(on) {
  for (const { map } of readyViews()) for (const id of LAYERS) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}
