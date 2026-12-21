'use strict';

// The runway safety logic on the map (STATE-MODEL-PLAN-S4-ALERTS Task 13; ASDE-X): a red octagon around each target of
// a RUNWAY alert, a square around a target the tower inhibited. Which alert stands and which target is inhibited is
// crc-sync's (efsp-alerts); this draws it. `runwayAlertFeatures` is pure.

import { alertsOfKind, runwayInhibitedTargets } from './panels/efsp/alerts-state.js';
import { onEfspChanged } from './panels/efsp/efsp-change-bus.js';
import { tracks } from './picture.js';
import { map, mapReady } from './map-handle.js';

export const OCTAGON_M = 150;
const SQUARE_M = 120;
const M_PER_DEG = 111320;

/** A closed ring of `n` corners `r` metres around a point, the first corner rotated by `rot` degrees. */
function ring(lat, lon, r, n, rot) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = ((rot + (360 * i) / n) * Math.PI) / 180;
    out.push([lon + (r * Math.sin(a)) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180)), lat + (r * Math.cos(a)) / M_PER_DEG]);
  }
  return out;
}

const shape = (kind, trackId, lat, lon, r, n, rot) => ({
  type: 'Feature', properties: { shape: kind, trackId }, geometry: { type: 'Polygon', coordinates: [ring(lat, lon, r, n, rot)] },
});

/**
 * @param {object[]} alerts the current alerts (any kind; RUNWAY ones are drawn)
 * @param {string[]} inhibited the inhibited targets
 * @param {(trackId) => {lat, lon}|null} posOf where an inhibited target is in the picture
 */
export function runwayAlertFeatures(alerts, inhibited, posOf) {
  const features = [];
  for (const a of alerts) {
    if (a.kind !== 'RUNWAY') continue;
    for (const t of a.targets || []) features.push(shape('OCTAGON', t.trackId, t.lat, t.lon, OCTAGON_M, 8, 22.5));
  }
  for (const id of inhibited) {
    const p = posOf(id);
    if (p) features.push(shape('SQUARE', id, p.lat, p.lon, SQUARE_M, 4, 45));
  }
  return { type: 'FeatureCollection', features };
}

/** Adds the source and its line layer (map-setup.js, at load) and keeps them current. */
export function addRunwayAlertLayer() {
  map.addSource('runway-alerts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'runway-alerts', type: 'line', source: 'runway-alerts',
    paint: { 'line-width': 2, 'line-color': ['match', ['get', 'shape'], 'OCTAGON', '#FF3C3C', '#E6E6E6'] },
  });
  const refresh = () => {
    if (!mapReady || !map.getSource('runway-alerts')) return;
    const posOf = (id) => { const t = tracks.get(String(id)); return t ? { lat: t.lat, lon: t.lon } : null; };
    map.getSource('runway-alerts').setData(runwayAlertFeatures(alertsOfKind('RUNWAY'), runwayInhibitedTargets(), posOf));
  };
  onEfspChanged('alerts', refresh);
  onEfspChanged('map', refresh);
}
