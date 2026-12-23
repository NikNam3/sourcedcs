'use strict';
import { facilityOfPosition, groundOf } from '../panels/efsp/facility-topology.js';
import { getActiveRadars } from '../picture.js';
import { isFacilityType, isGroundType } from './map-types.js';

const GROUND_MIN_ZOOM = 12;   // about 8 NM across: the airfield, its pattern, and the surface radar's 4 NM round it
const GROUND_REACH_DEG = 0.1; // 6 NM

/** A Ground map stays at its airfield. */
function limitGround(map, at) {
  map.setMinZoom(GROUND_MIN_ZOOM);
  if (!at) return;
  const lon = GROUND_REACH_DEG / Math.cos(at.lat * Math.PI / 180);
  map.setMaxBounds([[at.lon - lon, at.lat - GROUND_REACH_DEG], [at.lon + lon, at.lat + GROUND_REACH_DEG]]);
}

const APPROACH_REACH_M = 60 * 1852; // the furthest out: 60 NM each way round the radars
const M_PER_DEG = 111320, TILE_PX = 512;
const SLACK = 1.001; // bounds of exactly the panel's size would nudge the zoom at every rounding

/** The radars an Approach map keeps to: its Facility's approach radars, else what else that Facility looks through (a tower has no approach
 * radar), whatever a Center or another approach control held beside it sees. A map that names no Facility goes by the kind alone. */
export function approachRadars(radars, facility) {
  const its = facility ? radars.filter(r => (r.grantedBy ?? []).some(p => facilityOfPosition(p) === facility)) : radars;
  const approach = its.filter(r => r.type === 'approach' || r.carrierRadar === 'approach');
  return approach.length ? approach : its;
}

// The world as MapLibre lays it out: a square of side 1, y from the north.
const xOf = (lon) => (lon + 180) / 360, lonOf = (x) => x * 360 - 180;
const yOf = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2, latOf = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;

/** What the radars reach, each no further than `most` metres. */
function boxOf(radars, most) {
  const reach = radars.map(r => ({ r, lat: Math.min(r.rangeM, most) / M_PER_DEG, lon: Math.min(r.rangeM, most) / (M_PER_DEG * Math.cos(r.lat * Math.PI / 180)) }));
  return {
    west: Math.min(...reach.map(({ r, lon }) => xOf(r.lon - lon))), east: Math.max(...reach.map(({ r, lon }) => xOf(r.lon + lon))),
    north: Math.min(...reach.map(({ r, lat }) => yOf(r.lat + lat))), south: Math.max(...reach.map(({ r, lat }) => yOf(r.lat - lat))),
  };
}

/**
 * How far out an Approach map goes and how far it can be moved, in a panel of this size. The furthest out it shows 60 NM round its radars on the
 * shorter side. The bounds are never smaller than what the panel shows then: MapLibre zooms in until a map fits its bounds, which on a
 * tall or a wide panel cut the 60 NM to less than 30.
 * @param {object[]} radars not empty @param {{ width: number, height: number }} px
 * @returns {{ minZoom: number, bounds: [[number, number], [number, number]] }}
 */
export function approachLimits(radars, { width, height }) {
  const near = boxOf(radars, APPROACH_REACH_M), all = boxOf(radars, Infinity);
  const minZoom = Math.max(0, Math.log2(Math.min(width / (near.east - near.west), height / (near.south - near.north)) / TILE_PX));
  const world = TILE_PX * 2 ** minZoom, x = (near.west + near.east) / 2, y = (near.north + near.south) / 2;
  const halfX = width / world / 2 * SLACK, halfY = height / world / 2 * SLACK;
  return { minZoom, bounds: [
    [lonOf(Math.min(all.west, x - halfX)), latOf(Math.max(all.south, y + halfY))],
    [lonOf(Math.max(all.east, x + halfX)), latOf(Math.min(all.north, y - halfY))],
  ] };
}

// ── Zoom + pan limits ─────────────────────────────────────────────────────
// An Approach map: approachLimits. The others: computes the bounding rectangle of all active radar coverage areas (each
// radar treated as a square), then enforces that rectangle as the map bounds
// and sets minZoom so the full coverage area is always visible.
export function updateZoomLimits({ map, type, field, facility }) {
  if (isGroundType(type)) { limitGround(map, groundOf(field)?.at); return; }
  const approach = isFacilityType(type);
  const radars = approach ? approachRadars(getActiveRadars(), facility) : getActiveRadars();

  if (radars.length === 0) {
    map.setMaxBounds(null);
    map.setMinZoom(2);
    return;
  }

  if (approach) {
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    if (!width || !height) return; // behind another tab: when it is shown (map-setup.js)
    const { minZoom, bounds } = approachLimits(radars, { width, height });
    map.setMinZoom(minZoom);
    map.setMaxBounds(bounds);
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

  // minZoom: just enough to see the full coverage rect at screen size
  const spanDeg = Math.max(maxLat - minLat, (maxLon - minLon) * 0.65);
  const minZoom = spanDeg > 12 ? 4 : spanDeg > 5 ? 5 : spanDeg > 2 ? 6 : 7;
  map.setMinZoom(minZoom);
}
