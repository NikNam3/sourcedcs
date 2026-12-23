'use strict';

// The published points on the scope map (crc-sync docs/adr/0193): the mission points' triangle, font and colour, so a point
// looks the same wherever it comes from. A navaid has a symbol of its own. A boundary point and a navaid have their names at every zoom,
// the others from closer in. The layer menu's Points switch shows them (airspace-layer.js).

import { setSourceData } from './maps/views.js';
import { publishedPoints, publishedPointsGeoJson } from './published-points.js';

const SOURCE = 'published-points';
const NAMES_FROM_ZOOM = 7;
export const NAVAID_LAYERS = { icons: 'navaid-icons', names: 'navaid-names' };
const WAYPOINT_NAMES = ['pubpt-names', 'pubpt-names-boundary'];
/** The name layers, for the text size and the navpoint colour (geojson.js applyScale, map-style.js applyColors). */
export const PUBLISHED_NAME_LAYERS = [...WAYPOINT_NAMES, NAVAID_LAYERS.names];
/** The waypoints', without the navaids'. */
export const PUBLISHED_POINT_LAYERS = ['pubpt-icons', ...WAYPOINT_NAMES];
const IS_NAVAID = ['!=', ['get', 'navaid'], ''], IS_WAYPOINT = ['==', ['get', 'navaid'], ''];

const nameLayer = (id, filter, more = {}) => ({
  id, type: 'symbol', source: SOURCE, filter, ...more,
  layout: { visibility: 'none', 'text-field': ['get', 'name'], 'text-font': ['Roboto Regular', 'Noto Sans Regular'], 'text-size': 9,
    'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-allow-overlap': false, 'text-ignore-placement': false },
  paint: { 'text-color': '#3a5a3a', 'text-opacity': 0.9 },
});

/** One registration line in map-layers-overlays.js. A later layer's name is placed first: a boundary point's before the others'. */
export function registerPublishedPointLayers(map) {
  map.addSource(SOURCE, { type: 'geojson', data: publishedPointsGeoJson([]) });
  const icons = (id, image, filter) => map.addLayer({ id, type: 'symbol', source: SOURCE, filter,
    layout: { visibility: 'none', 'icon-image': image, 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': 0.85 } });
  icons('pubpt-icons', 'navpt', IS_WAYPOINT);
  icons(NAVAID_LAYERS.icons, 'navaid', IS_NAVAID);
  map.addLayer(nameLayer('pubpt-names', ['all', IS_WAYPOINT, ['!', ['get', 'boundary']]], { minzoom: NAMES_FROM_ZOOM }));
  map.addLayer(nameLayer('pubpt-names-boundary', ['all', IS_WAYPOINT, ['get', 'boundary']]));
  map.addLayer(nameLayer(NAVAID_LAYERS.names, IS_NAVAID));
}

/** Redraw from the last frame. */
export function refreshPublishedPoints() {
  setSourceData(SOURCE, publishedPointsGeoJson(publishedPoints()));
}

export function showPublishedPoints({ map }, on) {
  for (const id of [...PUBLISHED_POINT_LAYERS, ...Object.values(NAVAID_LAYERS)]) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}
