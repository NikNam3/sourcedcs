'use strict';

// The ships of this session on the radar maps (ship-features.js). On the other maps a ship is a contact as any other.

import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { airspaceAreas } from '../panels/airspace/airspace-store.js';
import { flightHats } from '../panels/flight/flight-store.js';
import { shipIds, shipNow } from '../panels/ship/ship-reads.js';
import { ringOf } from '../airspace-shapes.js';
import { backgroundShow } from './approach-look.js';
import { isRadarType } from './map-types.js';
import { litColours, RADAR_COLOURS } from './radar-colours.js';
import { shipFeatures } from './ship-features.js';
import { isDrawnOn } from './ship-maps.js';
import { readyViews } from './views.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
const FONT = ['Roboto Regular', 'Noto Sans Regular'], ICON = 'radar-ship';
const HULL = [[-3.5, 8], [-3.5, -5], [0, -10], [3.5, -5], [3.5, 8]], ICON_PX = 24, RATIO = 2, WHITE = '#d9dcd6';

function hull() {
  const canvas = Object.assign(document.createElement('canvas'), { width: ICON_PX * RATIO, height: ICON_PX * RATIO }), ctx = canvas.getContext('2d');
  ctx.scale(RATIO, RATIO);
  ctx.translate(ICON_PX / 2, ICON_PX / 2);
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  HULL.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.fill();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

const is = (kind, ...more) => ['all', ['==', ['get', 'is'], kind], ...more];

/** One registration line in map-layers-overlays.js: below the tracks. */
export function registerShipLayers(map) {
  map.addImage(ICON, hull(), { pixelRatio: RATIO });
  map.addSource('radar-ships', { type: 'geojson', data: EMPTY });
  const line = (id, dashed, paint = {}) => map.addLayer({ id, type: 'line', source: 'radar-ships', filter: is('line', ['==', ['get', 'dashed'], dashed]), paint: { 'line-color': ['get', 'colour'], 'line-width': 1, ...paint } });
  line('radar-ship-lines', false);
  line('radar-ship-lines-dashed', true, { 'line-dasharray': [4, 4] });
  const text = { 'text-field': ['get', 'text'], 'text-font': FONT, 'text-allow-overlap': true, 'text-ignore-placement': true };
  map.addLayer({ id: 'radar-ship-names', type: 'symbol', source: 'radar-ships', filter: is('name'), layout: { ...text, 'text-size': 10, 'text-anchor': 'left', 'text-offset': [0.4, 0] }, paint: { 'text-color': ['get', 'colour'] } });
  map.addLayer({ id: 'radar-ship-icons', type: 'symbol', source: 'radar-ships', filter: is('ship'),
    layout: { ...text, 'icon-image': ICON, 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'text-size': 11, 'text-justify': 'left', 'text-anchor': 'top-right', 'text-offset': [-1, 0.6] },
    paint: { 'text-color': WHITE } });
}

function draw() {
  const views = readyViews().filter(v => isRadarType(v.type)), ids = shipIds();
  const looks = views.length ? ids.map(shipNow).filter(Boolean) : [], areas = airspaceAreas(), hats = flightHats(), rings = new Map(looks.length ? areas.filter(a => a.kind !== 'ROUTE').map(a => [a.id, (ringOf(a.geometry) ?? []).map(([lat, lon]) => [lon, lat])]) : []);
  const on = (view) => (views.includes(view) ? looks.filter(l => isDrawnOn(view, l, areas, hats)) : []);
  for (const view of readyViews()) view.map.getSource('radar-ships')?.setData(on(view).length ? shipFeatures(on(view), rings, litColours(RADAR_COLOURS, backgroundShow(view).bright)) : EMPTY);
}
onEfspChanged('ship', draw);
