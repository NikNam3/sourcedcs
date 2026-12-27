'use strict';
import { groundOf } from '../panels/efsp/facility-topology.js';
import { getActiveRadars } from '../picture.js';
import { approachRadars } from './approach-radars.js';
import { zoneRound } from './ground-zones.js';
import { isFacilityType, isGroundType } from './map-types.js';

const APPROACH_REACH_M = 60 * 1852; // the furthest out: 60 NM each way round the radars
const M_PER_DEG = 111320, TILE_PX = 512;
const SLACK = 1.001; // bounds of exactly the panel's size would nudge the zoom at every rounding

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
  return limitsFor(boxOf(radars, APPROACH_REACH_M), boxOf(radars, Infinity), { width, height });
}

/** `near` is all in sight at the furthest out, on the shorter side; the map can be moved over `all`. */
function limitsFor(near, all, { width, height }) {
  const minZoom = Math.max(0, Math.log2(Math.min(width / (near.east - near.west), height / (near.south - near.north)) / TILE_PX));
  const world = TILE_PX * 2 ** minZoom, x = (near.west + near.east) / 2, y = (near.north + near.south) / 2;
  const halfX = width / world / 2 * SLACK, halfY = height / world / 2 * SLACK;
  return { minZoom, bounds: [
    [lonOf(Math.min(all.west, x - halfX)), latOf(Math.max(all.south, y + halfY))],
    [lonOf(Math.max(all.east, x + halfX)), latOf(Math.min(all.north, y - halfY))],
  ] };
}

const GROUND_REACH_M = 6 * 1852;  // of an airfield without a control zone, and the least: its pattern, and the surface radar's 4 NM round it
const ROUND_ZONE = 1.06;          // a zone's line is not to lie on the edge of the panel

/** How far out a Ground map goes: its airfield's control zone, whole. @param {{ lat, lon }} at @param {[number, number][]|null} zone ring of [lon, lat] */
export function groundLimits(at, zone, px) {
  const field = boxOf([{ ...at, rangeM: GROUND_REACH_M }], Infinity);
  if (!zone) return limitsFor(field, field, px);
  const xs = zone.map(p => xOf(p[0])), ys = zone.map(p => yOf(p[1]));
  const wide = (low, high) => { const more = (high - low) * (ROUND_ZONE - 1) / 2; return [low - more, high + more]; };
  const [west, east] = wide(Math.min(...xs), Math.max(...xs)), [north, south] = wide(Math.min(...ys), Math.max(...ys));
  const near = { west: Math.min(west, field.west), east: Math.max(east, field.east), north: Math.min(north, field.north), south: Math.max(south, field.south) };
  return limitsFor(near, near, px);
}

/** Sets them on the map; not while its panel has no size, behind another tab: when it is shown (map-setup.js). */
function setLimits(map, limitsOf) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  if (!width || !height) return;
  const { minZoom, bounds } = limitsOf({ width, height });
  map.setMinZoom(minZoom);
  map.setMaxBounds(bounds);
}

// ── Zoom + pan limits ─────────────────────────────────────────────────────
// An Approach map: approachLimits. The others: computes the bounding rectangle of all active radar coverage areas (each
// radar treated as a square), then enforces that rectangle as the map bounds
// and sets minZoom so the full coverage area is always visible.
export function updateZoomLimits({ map, type, field, facility }) {
  if (isGroundType(type)) {
    const at = groundOf(field)?.at;
    if (at) setLimits(map, px => groundLimits(at, zoneRound(at), px));
    return;
  }
  const approach = isFacilityType(type);
  const radars = approach ? approachRadars(getActiveRadars(), facility) : getActiveRadars();

  if (radars.length === 0) {
    map.setMaxBounds(null);
    map.setMinZoom(2);
    return;
  }

  if (approach) {
    setLimits(map, px => approachLimits(radars, px));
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
