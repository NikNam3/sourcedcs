'use strict';

// The airspaces on the scope map (docs/wip/DES-AIRSPACE.md §3.8): hot solid with every hot block and its end, cold dashed with its next
// booking, a prohibited area solid, everything else a thin outline with its limits. Grey only. Every word and limit is the server's
// (crc-sync src/airspace/view.js); which areas show is the layer menu's (airspace-layer-menu.js). `buildAirspaceFeatures` is pure.

import { corridorRing, ringOf } from './airspace-shapes.js';
import { decide, mountAirspaceLayerMenu, pruneOverrides, sanitizeMenu, stateOf } from './airspace-layer-menu.js';
import { readyViews } from './maps/views.js';
import { isTacticalType } from './maps/map-types.js';
import { missionData } from './picture.js';
import { saveSettings, settings } from './settings.js';
import { onEfspChanged } from './panels/efsp/efsp-change-bus.js';
import { AIRSPACE_ATTRIBUTION } from './airspace-attribution.js';
import { airspaceAreas, airspaceRows, airspaceState } from './panels/airspace/airspace-store.js';
import { showPublishedPoints } from './published-points-layer.js';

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
function linesOf(area, rows) {
  const own = rows.filter(r => r.airspaceId === area.id && r.bookingId !== null);
  const hot = own.filter(r => r.hot);
  if (hot.length > 0) return hot.map(r => `${r.block} until ${r.end}`);
  if (own.length > 0) return [`${own[0].block} from ${own[0].start}`];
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

function drawRoute(area, shown, style) {
  const fixes = area.legs.map(l => ({ lat: l.fix.lat, lon: l.fix.lon, widthNm: l.widthNm }));
  return { outlines: shown.drawsCorridor ? [closed(corridorRing(fixes, area.defaultWidthNm), style)] : [],
    centrelines: shown.drawsCentreline ? [feature('LineString', fixes.map(f => [f.lon, f.lat]), style)] : [],
    labels: routeLabels(area.legs) };
}

function drawArea(area, rows, style) {
  const ring = ringOf(area.geometry);
  if (!ring) return { outlines: [], centrelines: [], labels: [] };
  // A class's label stands on its northern edge: the middle of an approach's airspace is the airport.
  return { outlines: [closed(ring, style)], centrelines: [], labels: [{ lines: linesOf(area, rows), at: area.kind === 'JURISDICTION' ? northOf(ring) : middleOf(ring) }] };
}

/**
 * @param {AreaView[]} areas @param {RowView[]} rows the server's
 * @returns {{ outlines, centrelines, labels }} GeoJSON; `dashed`, `thin` and `colour` are what the paint reads
 */
export function buildAirspaceFeatures(areas, rows, menu, theater, { lightMode = false } = {}) {
  const colours = lightMode ? OUTLINE_COLOUR.light : OUTLINE_COLOUR.dark;
  const drawn = areas.flatMap(area => {
    const state = stateOf(area, rows);
    const shown = decide(area, state, menu, theater);
    if (!shown.shown) return [];
    const style = { id: area.id, dashed: state === 'COLD', thin: state === null, colour: state === 'HOT' ? colours.active : colours.other };
    const { outlines, centrelines, labels } = area.kind === 'ROUTE' ? drawRoute(area, shown, style) : drawArea(area, rows, style);
    return [{ outlines, centrelines, labels: shown.drawsLabel ? labels.map(l => feature('Point', lonLat(l.at), { ...style, text: [area.id, ...l.lines].join('\n') })) : [] }];
  });
  return { outlines: collection(drawn.flatMap(d => d.outlines)), centrelines: collection(drawn.flatMap(d => d.centrelines)), labels: collection(drawn.flatMap(d => d.labels)) };
}

// ── the map ─────────────────────────────────────────────────────────────────────────────────────

/** A tactical map's own menu; one that has none yet starts with the menu last set on any map. */
const menuOf = (view) => { view.show.airspaceMenu ??= sanitizeMenu(settings.airspaceMenu); return view.show.airspaceMenu; };
const tacticalViews = () => readyViews().filter(v => isTacticalType(v.type));
export const currentTheater = () => missionData?.theatre || '';
function applyMenu(view, menu) {
  view.show.airspaceMenu = menu; view.save();
  settings.airspaceMenu = menu; saveSettings();
  refreshAirspaceLayers();
}

const EMPTY = collection([]);
let _last = { outlines: EMPTY, centrelines: EMPTY, labels: EMPTY };
/** What the map was last given (the e2e specs read it; MapLibre does not keep the data object). */
export function lastAirspaceFeatures() { return _last; }

/** One registration line in map-layers-overlays.js: the sources and layers, below the tracks. */
export function registerAirspaceLayers(map) {
  map.addSource('airspace-outlines', { type: 'geojson', data: EMPTY, attribution: AIRSPACE_ATTRIBUTION });
  for (const id of ['airspace-centrelines', 'airspace-labels']) map.addSource(id, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'airspace-outline-solid', type: 'line', source: 'airspace-outlines', filter: ['!', ['get', 'dashed']],
    paint: { 'line-color': ['get', 'colour'], 'line-width': ['case', ['get', 'thin'], 1, 1.5], 'line-opacity': ['case', ['get', 'thin'], 0.7, 0.9] } });
  map.addLayer({ id: 'airspace-outline-dashed', type: 'line', source: 'airspace-outlines', filter: ['get', 'dashed'],
    paint: { 'line-color': ['get', 'colour'], 'line-width': 1.3, 'line-opacity': 0.85, 'line-dasharray': [4, 3] } });
  map.addLayer({ id: 'airspace-centrelines', type: 'line', source: 'airspace-centrelines',
    paint: { 'line-color': ['get', 'colour'], 'line-width': 1, 'line-opacity': 0.8, 'line-dasharray': [1, 3] } });
  map.addLayer({ id: 'airspace-labels', type: 'symbol', source: 'airspace-labels',
    layout: { 'text-field': ['get', 'text'], 'text-font': ['Roboto Regular', 'Noto Sans Regular'], 'text-size': 10, 'text-justify': 'center', 'text-allow-overlap': false },
    paint: { 'text-color': ['get', 'colour'], 'text-halo-color': 'rgba(0,0,0,0.6)', 'text-halo-width': 1 } });
}

/** Redraw from the store and the menu. Cheap; runs on every airspace, menu and theater change. */
export function refreshAirspaceLayers() {
  for (const m of _menus) m.refresh();
  const areas = airspaceAreas();
  const theater = currentTheater();
  for (const view of tacticalViews()) {
    // the switch of an airspace that is gone is dropped
    if (areas.length) view.show.airspaceMenu = pruneOverrides(menuOf(view), theater, areas.map(a => a.id));
    const menu = menuOf(view);
    _last = buildAirspaceFeatures(areas, airspaceRows(), menu, theater, { lightMode: !!settings.lightMode });
    for (const part of ['outlines', 'centrelines', 'labels']) view.map.getSource(`airspace-${part}`).setData(_last[part]);
    showPublishedPoints(view, menu.layers.points);
  }
}
onEfspChanged('airspace', refreshAirspaceLayers);

// ── the menu, from a button on each tactical map ────────────────────────────────────────────────

const _menus = new Set();
function _mount(host, view) {
  const menu = mountAirspaceLayerMenu(host, { getMenu: () => menuOf(view), setMenu: (m) => applyMenu(view, m), getAreas: airspaceAreas, getRows: airspaceRows, getTheater: currentTheater });
  _menus.add(menu);
  return menu;
}

const BUTTON_TEXT = { NONE: 'NO AIRSPACE DATA', OLD: 'Airspaces OLD' };

/** The small "Airspaces" button on a map, which also says when there is no airspace data; it opens the same menu. Returns its removal. */
export function mountAirspaceMenuButton(view) {
  const { container, buttons } = view;
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'airspace-menu-map-btn';
  const pop = document.createElement('div'); pop.className = 'airspace-menu-pop'; pop.hidden = true;
  const say = () => {
    btn.textContent = `${BUTTON_TEXT[airspaceState()] ?? 'Airspaces'} ${pop.hidden ? '▾' : '▴'}`;
    btn.setAttribute('aria-expanded', String(!pop.hidden));
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; say(); });
  say();
  _buttons.add(say);
  buttons.append(btn);
  container.append(pop);
  const menu = _mount(pop, view);
  return () => { _buttons.delete(say); _menus.delete(menu); };
}

const _buttons = new Set(); // each map's button text
onEfspChanged('airspace', () => { for (const say of _buttons) say(); });
