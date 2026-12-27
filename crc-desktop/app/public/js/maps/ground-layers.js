'use strict';

// The Ground map's own layers (docs/adr/0201): EuroScope's surface radar look. The pavement is black, the ground round it grey, so what an
// aircraft can roll on stands out without a line. From the basemap's airfield shapes, a taxiway being a line there: its width is ours.
// Everything else a map has is away, and stays away: a layer added later shows here only when SHOWN says so.

import { AERODROME_SOURCE } from '../airport-surface.js';
import { zoneRings } from './ground-zones.js';
import { litColours, RADAR_COLOURS } from './radar-colours.js';

const COLOURS = { outside: '#000000', grass: '#323232', shoulder: '#5a5a5a', pavement: '#000000', centreline: '#5c5c00', name: '#00b4b4', zone: RADAR_COLOURS.sector };
const FONT = ['Roboto Regular', 'Noto Sans Regular'];
const MIDDLE = [0, 0.15]; // MapLibre puts Roboto's capitals and figures that much too high, in text heights
const EMPTY = { type: 'FeatureCollection', features: [] };
const SHOWN = /^(Background|ground-(?!ring)|leader-lines|unit-|atc-|center-targets|trail-dots|measure-|runway-alerts|conflict-alert|scope-gesture)/;
const OWN = /^ground-(?!ring)/;
const BELOW_TRACKS = 'Country labels'; // the first of the style's name layers: under everything the app adds

const M_PER_PX_AT_0 = 78271.517; // at the equator, with MapLibre's 512 px tiles
/** A line as wide as `metres` on the ground at every zoom. */
function metresWide(metres, lat) {
  const at = (zoom) => (metres * 2 ** zoom) / (M_PER_PX_AT_0 * Math.cos((lat * Math.PI) / 180));
  return ['interpolate', ['exponential', 2], ['zoom'], 10, at(10), 22, at(22)];
}

const is = (type, ...classes) => ['all', ['==', '$type', type], ['in', 'class', ...classes]];
const PAVED = is('Polygon', 'apron', 'taxiway', 'runway', 'helipad'), TAXIWAY = is('LineString', 'taxiway'), RUNWAY = is('LineString', 'runway');

/** One layer per step from the ground up. @param {object} map @param {number} lat the airfield's */
export function registerGroundLayers(map, lat) {
  const add = (layer) => map.addLayer({ ...(!layer.source && { source: AERODROME_SOURCE, 'source-layer': 'aeroway' }), ...layer }, BELOW_TRACKS);
  const line = (id, filter, metres, colour, cap = 'round') => add({ id, type: 'line', filter, layout: { 'line-cap': cap, 'line-join': 'round' },
    paint: { 'line-color': colour, 'line-width': metresWide(metres, lat) } });
  const fill = (id, colour) => add({ id, type: 'fill', filter: PAVED, paint: { 'fill-color': colour, 'fill-antialias': false } });

  // The strip beside a runway is wider than what a basemap tile holds of its neighbours: drawn from the tiles it had gaps at their edges.
  map.addSource('ground-strips', { type: 'geojson', data: EMPTY, maxzoom: 15, buffer: 512 });
  map.addSource('ground-ends', { type: 'geojson', data: EMPTY });
  map.addSource('ground-zones', { type: 'geojson', data: EMPTY });
  map.addSource('ground-names', { type: 'geojson', data: EMPTY }); // ground-names.js

  add({ id: 'ground-zones', type: 'line', source: 'ground-zones', paint: { 'line-color': COLOURS.zone, 'line-width': 1, 'line-dasharray': [7, 5] } }); // as on a radar map
  line('ground-grass-taxiways', TAXIWAY, 190, COLOURS.grass);
  line('ground-grass-aprons', PAVED, 130, COLOURS.grass);
  fill('ground-grass-inside', COLOURS.grass);
  add({ id: 'ground-grass-runways', type: 'line', source: 'ground-strips', paint: { 'line-color': COLOURS.grass, 'line-width': metresWide(330, lat) } });
  line('ground-shoulders', RUNWAY, 100, COLOURS.shoulder, 'butt');
  fill('ground-pavement', COLOURS.pavement);
  line('ground-pavement-edges', PAVED, 8, COLOURS.pavement);
  line('ground-taxiways', TAXIWAY, 25, COLOURS.pavement);
  line('ground-runways', RUNWAY, 60, COLOURS.pavement, 'butt');
  add({ id: 'ground-centrelines', type: 'line', filter: TAXIWAY, paint: { 'line-color': COLOURS.centreline, 'line-width': 1 } });
  const name = (id, source, more) => add({ id, type: 'symbol', source, paint: { 'text-color': COLOURS.name }, ...more,
    layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-offset': MIDDLE, ...more.layout } });
  name('ground-surface-names', 'ground-names', { minzoom: 13, layout: { 'text-size': 11 } });
  name('ground-end-names', 'ground-ends', { layout: { 'text-size': 12, 'text-allow-overlap': true } });
}

const NAMES = ['ground-surface-names', 'ground-end-names'];
/** What the switch `bright` changes. The pavement is black at any brightness. */
const LIT = [['ground-grass-taxiways', 'line-color', 'grass'], ['ground-grass-aprons', 'line-color', 'grass'], ['ground-grass-inside', 'fill-color', 'grass'], ['ground-grass-runways', 'line-color', 'grass'],
  ['ground-shoulders', 'line-color', 'shoulder'], ['ground-centrelines', 'line-color', 'centreline'], ['ground-zones', 'line-color', 'zone'], ...NAMES.map(id => [id, 'text-color', 'name'])];

const opposite = (name) => String(((parseInt(name, 10) + 17) % 36) + 1).padStart(2, '0') + ({ L: 'R', R: 'L', C: 'C' }[name.at(-1)] ?? '');
/** One line per runway, between its two ends. */
export const runwayLines = (ends) => ends.flatMap((a) => {
  const b = ends.find(e => e.name === opposite(a.name));
  return b && a.name < b.name ? [[[a.lon, a.lat], [b.lon, b.lat]]] : [];
});

/** @param {{ map: object, show: object }} view @param {{ name: string, lat: number, lon: number }[]} ends the airfield's runway ends */
export function paintGroundMap({ map, show }, ends) {
  const see = (id, on) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  for (const { id } of map.getStyle().layers) if (!SHOWN.test(id)) see(id, false); else if (OWN.test(id)) see(id, true);
  see('ground-centrelines', show.centrelines);
  see('ground-zones', show.ctr);
  for (const id of NAMES) see(id, show.names);
  map.setPaintProperty('Background', 'background-color', COLOURS.outside);
  const colours = litColours(COLOURS, show.bright);
  for (const [id, property, name] of LIT) map.setPaintProperty(id, property, colours[name]);
  map.getSource('ground-strips').setData({ type: 'FeatureCollection', features: runwayLines(ends).map(coordinates => ({ type: 'Feature', properties: {},
    geometry: { type: 'LineString', coordinates } })) });
  map.getSource('ground-zones').setData({ type: 'FeatureCollection', features: zoneRings().map(coordinates => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })) });
  map.getSource('ground-ends').setData({ type: 'FeatureCollection', features: ends.map(({ name, lat, lon }) => ({ type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name } })) });
}
