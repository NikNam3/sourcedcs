'use strict';
import { groundOf } from '../panels/efsp/facility-topology.js';
import { getActiveRadars } from '../picture.js';
import { isGroundType } from './map-types.js';

const GROUND_MIN_ZOOM = 12;   // about 8 NM across: the airfield, its pattern, and the surface radar's 4 NM round it
const GROUND_REACH_DEG = 0.1; // 6 NM

/** A Ground map stays at its airfield. */
function limitGround(map, at) {
  map.setMinZoom(GROUND_MIN_ZOOM);
  if (!at) return;
  const lon = GROUND_REACH_DEG / Math.cos(at.lat * Math.PI / 180);
  map.setMaxBounds([[at.lon - lon, at.lat - GROUND_REACH_DEG], [at.lon + lon, at.lat + GROUND_REACH_DEG]]);
}

const APPROACH_REACH_M = 60 * 1852; // the furthest out: 60 NM each way across the shorter side of the panel
const EARTH_M = 40075016.7, TILE_PX = 512;

/** The approach radars: an Approach map keeps to them, whatever a Center Position held beside it sees. */
const approachRadars = (radars) => radars.filter(r => r.type === 'approach' || r.carrierRadar === 'approach');

/** The zoom at which `reachM` each way fills `px` at this latitude. */
export const zoomForReach = (reachM, lat, px) => Math.log2(EARTH_M * Math.cos(lat * Math.PI / 180) * px / (TILE_PX * 2 * reachM));

// ── Zoom + pan limits ─────────────────────────────────────────────────────
// Computes the bounding rectangle of all active radar coverage areas (each
// radar treated as a square), then enforces that rectangle as the map bounds
// and sets minZoom so the full coverage area is always visible.
export function updateZoomLimits({ map, type, field }) {
  if (isGroundType(type)) { limitGround(map, groundOf(field)?.at); return; }
  const own = type === 'APPROACH' ? approachRadars(getActiveRadars()) : [];
  const radars = own.length ? own : getActiveRadars();

  if (radars.length === 0) {
    map.setMaxBounds(null);
    map.setMinZoom(2);
    return;
  }

  let minLat = Infinity, maxLat = -Infinity;
  let minLon = Infinity, maxLon = -Infinity;

  for (const r of radars) {
    const latDeg = r.rangeM / 111320;
    const lonDeg = r.rangeM / (111320 * Math.cos(r.lat * Math.PI / 180)) * 1.5;
    minLat = Math.min(minLat, r.lat - latDeg);
    maxLat = Math.max(maxLat, r.lat + latDeg);
    minLon = Math.min(minLon, r.lon - lonDeg);
    maxLon = Math.max(maxLon, r.lon + lonDeg);
  }

  // Aggressive: pad only 3% so the view is tightly constrained
  const padLat = (maxLat - minLat) * 0.03;
  const padLon = (maxLon - minLon) * 0.03;

  map.setMaxBounds([
    [minLon - padLon, minLat - padLat],
    [maxLon + padLon, maxLat + padLat],
  ]);

  if (own.length) {
    const { clientWidth, clientHeight } = map.getContainer();
    const px = Math.min(clientWidth, clientHeight);
    if (px > 0) map.setMinZoom(zoomForReach(APPROACH_REACH_M, (minLat + maxLat) / 2, px)); // 0: a panel behind another tab
    return;
  }

  // minZoom: just enough to see the full coverage rect at screen size
  const spanDeg = Math.max(maxLat - minLat, (maxLon - minLon) * 0.65);
  const minZoom = spanDeg > 12 ? 4 : spanDeg > 5 ? 5 : spanDeg > 2 ? 6 : 7;
  map.setMinZoom(minZoom);
}
