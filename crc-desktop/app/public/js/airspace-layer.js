'use strict';

// The airspaces on the scope map (docs/wip/DES-AIRSPACE.md §3.8): hot solid with every hot block and its end, cold dashed with its next
// booking, a prohibited area solid, everything else a thin outline with its limits. Grey only. Every word and limit is the server's
// (crc-sync src/airspace/view.js); which areas show is the map's switches' (maps/radar-features.js shownAs, the radar maps' rule too). `buildAirspaceFeatures` is pure.

import { corridorRing, ringOf } from './airspace-shapes.js';
import { readyViews } from './maps/views.js';
import { isTacticalType } from './maps/map-types.js';
import { missionData } from './picture.js';
import { isLight } from './settings.js';
import { AIRSPACE_ATTRIBUTION } from './airspace-attribution.js';
import { airspaceAreas, airspaceRows } from './panels/airspace/airspace-store.js';
import { shownAs } from './maps/radar-features.js';
import { missionHhmm, worksAirports } from './maps/airspace-facts.js';

/** The Centers' areas come from openAIP (DES-OPENAIP §6: openAIP asks for a link to it wherever its data shows). */

export const OUTLINE_COLOUR = { dark: { active: '#9aa5b0', other: '#6c7782' }, light: { active: '#4d5963', other: '#8d98a3' } };

// ── what is drawn ───────────────────────────────────────────────────────────────────────────────

const lonLat = ([lat, lon]) => [lon, lat];
const feature = (type, coordinates, properties) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
const closed = (ring, properties) => feature('LineString', [...ring, ring[0]].map(lonLat), properties);
const collection = (features) => ({ type: 'FeatureCollection', features });
const middleOf = (points) => [0, 1].map(i => points.reduce((sum, p) => sum + p[i], 0) / points.length);
const northOf = (ring) => ring.reduce((a, b) => (b[0] > a[0] ? b : a));

/** What stands under an area's code: its hot blocks, else its next booking, else its limits. */
function linesOf(area, rows, state) {
  if (state.text) return state.text;
  const next = rows.find(r => r.airspaceId === area.id && r.bookingId !== null);
  if (next) return [`${next.block} from ${next.start}`];
  return [area.airspaceClass ? `Class ${area.airspaceClass} · ${area.limits}` : area.limits];
}

/** A route's limits and where they stand: at the middle of the legs in a row that have the same. */
function routeLabels(legs) {
  const flown = legs.slice(0, -1).map((leg, i) => ({ limits: leg.limits, at: middleOf([leg, legs[i + 1]].map(l => [l.fix.lat, l.fix.lon])) }));
  const runs = [];
  for (const leg of flown) {
    if (runs.at(-1)?.[0].limits === leg.limits) runs.at(-1).push(leg); else runs.push([leg]);
  }
  return runs.map(run => ({ lines: [run[0].limits], at: run[Math.floor((run.length - 1) / 2)].at }));
}

function drawRoute(area, style) {
  const fixes = area.legs.map(l => ({ lat: l.fix.lat, lon: l.fix.lon, widthNm: l.widthNm }));
  return { outline: area.legs.length < 2 ? null : closed(corridorRing(fixes, area.defaultWidthNm), style), labels: routeLabels(area.legs) };
}

function drawArea(area, rows, state, style) {
  const ring = ringOf(area.geometry);
  // A class's label stands on its northern edge: the middle of an approach's airspace is the airport.
  return { outline: ring && closed(ring, style), labels: ring ? [{ lines: linesOf(area, rows, state), at: area.kind === 'JURISDICTION' ? northOf(ring) : middleOf(ring) }] : [] };
}

/**
 * @param {AreaView[]} areas @param {RowView[]} rows the server's
 * @param {{ show: object, now: string, worksAirports: Function }} on the map's switches and what maps/radar-features.js shownAs asks for
 * @returns {{ outlines, labels }} GeoJSON; `dashed`, `thin` and `colour` are what the paint reads
 */
export function buildAirspaceFeatures(areas, rows, on, { light = false } = {}) {
  const colours = light ? OUTLINE_COLOUR.light : OUTLINE_COLOUR.dark;
  const outlines = [], labels = [];
  for (const area of areas) {
    const state = shownAs(area, rows, on);
    if (!state) continue;
    const style = { id: area.id, dashed: ['COLD', 'SOON'].includes(state.is), thin: state.is === 'PERMANENT' && !area.alwaysHot, colour: state.is === 'HOT' || area.alwaysHot ? colours.active : colours.other };
    const drawn = area.kind === 'ROUTE' ? drawRoute(area, style) : drawArea(area, rows, state, style);
    if (!drawn.outline) continue;
    outlines.push(drawn.outline);
    if (on.show.names) labels.push(...drawn.labels.map(l => feature('Point', lonLat(l.at), { ...style, text: [area.id, ...l.lines].join('\n') })));
  }
  return { outlines: collection(outlines), labels: collection(labels) };
}

// ── the map ─────────────────────────────────────────────────────────────────────────────────────

const tacticalViews = () => readyViews().filter(v => isTacticalType(v.type));
export const currentTheater = () => missionData?.theatre || '';

const EMPTY = collection([]);
let _last = { outlines: EMPTY, labels: EMPTY };
/** What the map was last given (the e2e specs read it; MapLibre does not keep the data object). */
export function lastAirspaceFeatures() { return _last; }

/** One registration line in map-layers-overlays.js: the sources and layers, below the tracks. */
export function registerAirspaceLayers(map) {
  map.addSource('airspace-outlines', { type: 'geojson', data: EMPTY, attribution: AIRSPACE_ATTRIBUTION });
  map.addSource('airspace-labels', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'airspace-outline-solid', type: 'line', source: 'airspace-outlines', filter: ['!', ['get', 'dashed']],
    paint: { 'line-color': ['get', 'colour'], 'line-width': ['case', ['get', 'thin'], 1, 1.5], 'line-opacity': ['case', ['get', 'thin'], 0.7, 0.9] } });
  map.addLayer({ id: 'airspace-outline-dashed', type: 'line', source: 'airspace-outlines', filter: ['get', 'dashed'],
    paint: { 'line-color': ['get', 'colour'], 'line-width': 1.3, 'line-opacity': 0.85, 'line-dasharray': [4, 3] } });
  map.addLayer({ id: 'airspace-labels', type: 'symbol', source: 'airspace-labels',
    layout: { 'text-field': ['get', 'text'], 'text-font': ['Roboto Regular', 'Noto Sans Regular'], 'text-size': 10, 'text-justify': 'center', 'text-allow-overlap': false },
    paint: { 'text-color': ['get', 'colour'], 'text-halo-color': 'rgba(0,0,0,0.6)', 'text-halo-width': 1 } });
}

/** Redraw from the store, on every tactical map (maps/radar-map.js says when). */
export function refreshAirspaceLayers() {
  for (const { map, show } of tacticalViews()) {
    _last = buildAirspaceFeatures(airspaceAreas(), airspaceRows(), { show, now: missionHhmm(), worksAirports }, { light: isLight() });
    for (const part of ['outlines', 'labels']) map.getSource(`airspace-${part}`).setData(_last[part]);
  }
}
