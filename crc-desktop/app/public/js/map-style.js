'use strict';
import { AIRPORT_SURFACE_LAYERS, airportSurfaceHeld, airportSurfacePaint, getAirportSurfacePositions } from './airport-surface.js';
import { buildDrawings, buildTextMarks } from './geojson.js';
import { updateIcons } from './icons.js';
import { refreshAirspaceLayers } from './airspace-layer.js';
import { isRadarType, isTacticalType } from './maps/map-types.js';
import { drawRadarOrGround } from './maps/ground-look.js';
import { readyViews, setSourceData } from './maps/views.js';
import { isLight, settings, THEMES } from './settings.js';
import { missionData } from './picture.js';
import { onEfspChanged } from './panels/efsp/efsp-change-bus.js';
import { getSignedOnPositions } from './panels/efsp/efsp-ws.js';

// The theme on the page and on every open map (DESK-SPLIT, split out of map-setup.js: the settings need it without importing
// the map's construction).

const tacticalViews = () => readyViews().filter(v => isTacticalType(v.type));
const radarViews = () => readyViews().filter(v => isRadarType(v.type));
const ownViews = () => readyViews().filter(v => !isTacticalType(v.type)); // their background is their own, whatever the theme

// ── Map theme ─────────────────────────────────────────────────────────────
// Switches base-layer colors between dark (radar scope) and light without
// reloading the style (which would destroy all custom GeoJSON layers).

/** The theme the settings say, on the whole window. */
export function applyTheme() {
  for (const name of new Set(Object.values(THEMES).flat())) document.body.classList.toggle(name, (THEMES[settings.theme] ?? []).includes(name));
  applyMapTheme();
}

export function applyMapTheme() {
  const light = isLight();
  for (const { map } of tacticalViews()) paintTheme(map, light);
  radarViews().forEach(drawRadarOrGround);
  if (missionData) { // the drawings' line colour follows the theme
    setSourceData('drawings', buildDrawings());
    setSourceData('text-marks', buildTextMarks());
  }
  refreshAirspaceLayers();
  // Re-register coalition icons with theme-correct colors
  updateIcons(light);
  applyAirportSurface();
}

function paintTheme(map, light) {
  // Background (land)
  map.setPaintProperty('Background', 'background-color', light ? '#f4f3f0' : '#000000');

  // Water — in dark mode use a distinct dark blue-grey so land/water are easy to tell apart
  map.setPaintProperty('Water', 'fill-color', light ? '#c0d8e8' : '#07111a');

  // Rivers
  map.setPaintProperty('River', 'line-color', light ? '#a0c0d8' : '#07111a');

  // Country borders
  map.setPaintProperty('Country border', 'line-color', light ? '#9a9690' : '#2a2a2a');

  // Airport zone fill, and the airport surface (U-SCOPE-SMALL): pavement a shade off the land, taxiways a shade above it,
  // runways brightest; names in the label grey (airport-surface.js airportSurfacePaint).
  map.setPaintProperty('Airport zone', 'fill-color', light ? '#e8e6e2' : '#000000');
  paintAirportSurface(map, airportSurfacePaint({ light }));
  // Runways (the video map's runways: always drawn, surface switch or not)
  map.setPaintProperty('Aeroway', 'line-color', light ? '#8a9a8a' : '#4a5a4a');

  // Elevation contour lines + height labels
  const contourColor = light ? '#8a6a3a' : '#a08050';
  map.setPaintProperty('elevation-contours-lines',  'line-color', contourColor);
  map.setPaintProperty('elevation-contours-labels', 'text-color', contourColor);
  map.setPaintProperty('elevation-contours-labels', 'text-halo-color', light ? '#ffffff' : '#000000');

  // Text labels — halo flips so text stays readable
  const labelPaint = light
    ? { color: '#3a3a3a', halo: '#ffffff' }
    : { color: '#5a6a5a', halo: '#000000' };

  const placePaint = light
    ? { color: '#2a2a2a', halo: '#ffffff' }
    : { color: '#404040', halo: '#000000' };

  map.setPaintProperty('Country labels',  'text-color',      placePaint.color);
  map.setPaintProperty('Country labels',  'text-halo-color', placePaint.halo);

  // Airport labels — halo only needed in dark mode for contrast
  map.setPaintProperty('airport-labels', 'text-halo-width', light ? 0 : 1);
  map.setPaintProperty('airport-labels', 'text-halo-color', light ? '#ffffff' : '#000000');

  // Measure line + label
  const measureColor = light ? '#333333' : '#ffffff';
  map.setPaintProperty('measure-line',  'line-color',  measureColor);
  map.setPaintProperty('measure-label', 'text-color',  measureColor);
  map.setPaintProperty('measure-label', 'text-halo-color', light ? '#ffffff' : '#000000');
  map.setPaintProperty('measure-label', 'text-halo-width', light ? 0 : 1.5);
  map.setPaintProperty('text-marks-labels', 'text-halo-color', light ? '#ffffff' : '#000000');
  map.setPaintProperty('airspace-labels', 'text-halo-color', light ? 'rgba(255,255,255,0.8)' : 'rgba(0,0,0,0.6)');
}

function paintAirportSurface(map, list) {
  for (const [id, prop, value] of list) if (map.getLayer(id)) map.setPaintProperty(id, prop, value);
}

/** The airport surface layers (airport-surface.js) stand on the tactical map of who holds a Position their Facility lists in the snapshot's `airportSurfacePositions` (H162). */
export function applyAirportSurface() {
  const held = airportSurfaceHeld(getAirportSurfacePositions(), getSignedOnPositions);
  const v = held ? 'visible' : 'none';
  for (const { map } of ownViews()) for (const id of AIRPORT_SURFACE_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  for (const { map } of tacticalViews()) for (const id of AIRPORT_SURFACE_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
}

// A sign-on or sign-off (Primary or Observer, efsp-ws.js) and a snapshot (the table) decide who sees the surface.
onEfspChanged(['positions', 'snapshot'], () => applyAirportSurface());
