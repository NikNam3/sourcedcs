'use strict';

// The sign-on map's style and layers (black, white and grey only) and the features they draw. The features are pure.

import { AIRSPACE_ATTRIBUTION } from '../../airspace-attribution.js';
import { ringOf } from '../../airspace-shapes.js';
import { labelPoint } from './label-point.js';

const by = (states, otherwise) => ['match', ['get', 'state'], ...Object.entries(states).flat(), otherwise];
const TEXT = { 'text-font': ['Roboto Regular', 'Noto Sans Regular'], 'text-size': 12, 'text-letter-spacing': 0.05 };

export const STYLE = { version: 8, glyphs: '/fonts/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#000000' } }] };

const EMPTY = { type: 'FeatureCollection', features: [] };

export function addMapLayers(map) {
  map.addSource('places', { type: 'geojson', data: EMPTY, attribution: AIRSPACE_ATTRIBUTION });
  map.addSource('marks', { type: 'geojson', data: EMPTY });
  const places = { source: 'places', filter: ['==', ['get', 'dashed'], false] };
  map.addLayer({ id: 'place-fill', type: 'fill', ...places, paint: { 'fill-color': by({ mine: '#3c3c3c', part: '#262626', no: '#070707' }, '#121212') } });
  map.addLayer({ id: 'place-held', type: 'fill', source: 'places', filter: ['in', ['get', 'state'], ['literal', ['other', 'asked']]], paint: { 'fill-pattern': 'held' } });
  map.addLayer({ id: 'place-line', type: 'line', ...places, layout: { 'line-sort-key': by({ mine: 2, part: 2, asked: 1 }, 0) },
    paint: { 'line-color': by({ mine: '#fff', part: '#fff', asked: '#fff', no: '#333' }, '#5a5a5a'), 'line-width': by({ mine: 1.6, part: 1.6 }, 1) } });
  map.addLayer({ id: 'approach', type: 'line', source: 'places', filter: ['==', ['get', 'dashed'], true],
    paint: { 'line-color': by({ mine: '#fff' }, '#999'), 'line-dasharray': [4, 3] } });
  // The names are placed first, being on top: an airport's text gives way to them. A `space` keeps a sector's own mark free.
  const text = { 'text-color': by({ mine: '#fff', part: '#fff', no: '#555' }, '#bbb') };
  map.addLayer({ id: 'airports', type: 'symbol', source: 'marks', filter: ['!=', ['get', 'icon'], ''], paint: text,
    layout: { ...TEXT, 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'text-field': ['get', 'text'], 'text-optional': true, 'symbol-sort-key': ['get', 'order'],
      'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.8 } });
  map.addLayer({ id: 'names', type: 'symbol', source: 'marks', filter: ['==', ['get', 'icon'], ''],
    layout: { ...TEXT, 'text-size': 14, 'text-field': ['get', 'text'] }, paint: { ...text, 'text-opacity': ['case', ['get', 'space'], 0, 1] } });
}

const polygon = (geometry, properties) => {
  const ring = ringOf(geometry);
  return ring && { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]].map(([lat, lon]) => [lon, lat])] } };
};
const point = ({ lat, lon }, properties) => ({ type: 'Feature', properties: { icon: '', space: false, order: 1, state: 'free', text: '', ...properties }, geometry: { type: 'Point', coordinates: [lon, lat] } });

const labels = new Map(); // an outline with the airports round it -> its label's point: worked out once
export function labelOf(place, airports) {
  const key = JSON.stringify([place.outlines, airports]);
  if (!labels.has(key)) {
    const rings = place.outlines.map(ringOf).filter(Boolean).sort((a, b) => b.length - a.length);
    labels.set(key, rings.length ? labelPoint(rings[0], airports) : null);
  }
  return labels.get(key);
}

/** Has the place more than one Position: its number stands in a mark of its own with a box for each (sector-marks.js). */
export const hasLayers = (place) => place.kind === 'AIRSPACE' && place.layers.length > 1;

/**
 * @param {Place[]} places @param {(place) => string} stateOf @param {(place) => boolean} isFocused
 * @returns {{ places: object, marks: object }} GeoJSON
 */
export function featuresOf(places, stateOf, isFocused) {
  const at = places.filter(p => p.at).map(p => p.at);
  const outlines = [], marks = [];
  places.forEach((place, index) => {
    const state = stateOf(place);
    if (place.kind === 'AIRSPACE') {
      outlines.push(...place.outlines.map(g => polygon(g, { index, state, dashed: false })));
      const label = labelOf(place, at);
      if (label) marks.push(point(label, hasLayers(place) ? { text: '00000', space: true, order: 0 } : { text: place.id, state, order: 0 }));
    } else if (place.at) {
      const mine = state === 'mine' || state === 'part';
      if (mine || isFocused(place)) outlines.push(...place.outlines.map(g => polygon(g, { index, state: mine ? 'mine' : 'free', dashed: true })));
      marks.push(point(place.at, { index, text: place.id, icon: `${place.kind === 'SHIP' ? 'ship' : 'airport'}${mine ? '-mine' : ''}`, state: mine || isFocused(place) ? 'mine' : 'free', order: mine || isFocused(place) ? 1 : 2 }));
    }
  });
  return { places: { type: 'FeatureCollection', features: outlines.filter(Boolean) }, marks: { type: 'FeatureCollection', features: marks } };
}

/** `[[west, south], [east, north]]` round these places, or null. */
export function boundsOf(places) {
  const points = places.flatMap(p => [...p.outlines.flatMap(g => ringOf(g) ?? []), ...(p.at ? [[p.at.lat, p.at.lon]] : [])]);
  if (!points.length) return null;
  const [lats, lons] = [points.map(p => p[0]), points.map(p => p[1])];
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}
