'use strict';

// The radar maps' own layers, and their background: what a Center or Approach map shows and hides of the layers every map has.

import { AIRSPACE_ATTRIBUTION } from '../airspace-attribution.js';
import { createNavaidIcon, createNavpointIcon } from '../icons.js';
import { NAVAID_LAYERS, PUBLISHED_POINT_LAYERS } from '../published-points-layer.js';
import { backgroundShow } from './approach-look.js';
import { litColours, RADAR_COLOURS } from './radar-colours.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
const LINE_PX = 1; // every line has one width (human)
const FONT = ['Roboto Regular', 'Noto Sans Regular'];
/** The lines the border tooltip looks for; hot areas have theirs too, unseen. Not the minimum altitudes': at a border it could not say which side. */
export const RADAR_BORDER_LAYERS = ['radar-lines', 'radar-lines-dashed', 'radar-lines-hot', 'radar-airways'];
const FIX_LAYERS = ['pubpt-icons', 'navpt-icons'];
export const RADAR_POINT_LAYERS = [NAVAID_LAYERS.icons, ...FIX_LAYERS];

const line = (id, filter, paint = {}) => ({ id, type: 'line', source: 'radar-lines', filter, paint: { 'line-color': ['get', 'colour'], 'line-width': LINE_PX, ...paint } });

/** One registration line in map-layers-overlays.js: below the tracks, the airways below the water. */
export function registerRadarLayers(map) {
  for (const id of ['radar-fills', 'radar-lines', 'radar-names']) map.addSource(id, { type: 'geojson', data: EMPTY, attribution: AIRSPACE_ATTRIBUTION });
  map.addSource('radar-airways', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'radar-airways', type: 'line', source: 'radar-airways', paint: { 'line-color': RADAR_COLOURS.airway, 'line-width': LINE_PX } }, 'Water');
  map.addLayer({ id: 'radar-airway-names', type: 'symbol', source: 'radar-airways',
    layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'tip'], 'text-font': FONT, 'text-size': 10, 'text-rotation-alignment': 'viewport' },
    paint: { 'text-color': RADAR_COLOURS.text } });
  map.addSource('radar-minimums', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'radar-minimums', type: 'line', source: 'radar-minimums', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': RADAR_COLOURS.minimum, 'line-width': LINE_PX } });
  map.addLayer({ id: 'radar-minimum-numbers', type: 'symbol', source: 'radar-minimums', filter: ['==', ['geometry-type'], 'Point'],
    layout: { 'text-field': ['get', 'text'], 'text-font': FONT, 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true },
    paint: { 'text-color': RADAR_COLOURS.text } });
  map.addLayer({ id: 'radar-fills', type: 'fill', source: 'radar-fills', paint: { 'fill-color': RADAR_COLOURS.hot, 'fill-antialias': false } });
  map.addLayer(line('radar-lines', ['all', ['!', ['get', 'dashed']], ['!', ['get', 'hot']]]));
  map.addLayer(line('radar-lines-dashed', ['all', ['get', 'dashed'], ['!', ['get', 'hot']]], { 'line-dasharray': [7, 5] }));
  map.addLayer(line('radar-lines-hot', ['get', 'hot'], { 'line-opacity': 0 }));
  map.addLayer({ id: 'radar-names', type: 'symbol', source: 'radar-names',
    layout: { 'text-field': ['get', 'text'], 'text-font': FONT, 'text-size': 10, 'text-allow-overlap': false },
    paint: { 'text-color': ['get', 'colour'] } });
}

const LAND = ['River', 'Country labels', 'Airport zone', 'elevation-contours-lines', 'elevation-contours-labels'];
const TACTICAL_ONLY = ['airspace-outline-solid', 'airspace-outline-dashed', 'airspace-labels', 'drawing-fills', 'drawing-lines', 'text-marks-labels', 'bullseye-icons'];
const FIX_NAMES = ['navpt-labels', ...PUBLISHED_POINT_LAYERS.filter(id => id !== 'pubpt-icons')];

const see = (map, ids, on) => { for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };

/** The fixes and the navaids, on every type of map. */
export function showPoints({ map, show }) {
  see(map, FIX_LAYERS, show.points);
  see(map, FIX_NAMES, show.points && show.names);
  see(map, [NAVAID_LAYERS.icons], show.navaids);
  see(map, [NAVAID_LAYERS.names], show.navaids && show.names);
}

/** The tactical map's switches; its colours are the theme's (map-style.js). */
export function showTacticalMap(view) {
  showPoints(view);
  see(view.map, ['drawing-fills', 'drawing-lines', 'text-marks-labels'], view.show.drawings);
}

/** Paints a radar map's background and shows what its switches say. */
export function paintRadarMap(view) {
  const { map } = view, show = backgroundShow(view), colours = litColours(RADAR_COLOURS, show.bright);
  see(map, [...LAND, ...TACTICAL_ONLY], false);
  see(map, ['Water'], show.water);
  see(map, ['Country border'], show.borders);
  showPoints({ map, show });
  see(map, ['radar-airway-names'], show.names);
  map.setPaintProperty('Background', 'background-color', colours.ground);
  map.setPaintProperty('Water', 'fill-color', 'rgba(0,0,0,0)');
  map.setPaintProperty('Water', 'fill-outline-color', colours.water);
  map.setPaintProperty('Country border', 'line-color', colours.border);
  map.setPaintProperty('Country border', 'line-width', LINE_PX);
  map.setPaintProperty('Aeroway', 'line-color', colours.text);
  map.setPaintProperty('radar-airways', 'line-color', colours.airway);
  map.setPaintProperty('radar-minimums', 'line-color', colours.minimum);
  map.setPaintProperty('radar-fills', 'fill-color', colours.hot);
  map.updateImage('navpt', createNavpointIcon(colours.symbol));
  map.updateImage('navaid', createNavaidIcon(colours.symbol));
  map.setPaintProperty('ref-dot-ring', 'circle-stroke-color', '#ffffff');
  for (const id of ['airport-labels', ...FIX_NAMES, NAVAID_LAYERS.names, 'radar-airway-names', 'radar-minimum-numbers']) map.setPaintProperty(id, 'text-color', colours.text);
}
