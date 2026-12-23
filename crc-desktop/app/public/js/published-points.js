'use strict';

// The published points of the AIRAC cycle (crc-sync docs/adr/0193) as the last `published-points` frame gave them. crc-sync
// leaves out every name the mission has and says where each one is, so nothing is compared here. A mission's own points hold
// one copy per coalition: `oncePerName` keeps the first.

import { haversineM, NM_M } from './geo.js';

const APART_M = NM_M; // same-named mission points farther apart than this are two points

let points = [];
/** @param {{ name: string, lat: number, lon: number, boundary: boolean, navaid: string|null }[]} next */
export function setPublishedPoints(next) { points = next; }
export const publishedPoints = () => points;

export const publishedPointsGeoJson = (list) => ({
  type: 'FeatureCollection',
  features: list.map(({ name, lat, lon, boundary, navaid }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name, boundary, navaid: navaid ?? '', ...(navaid && { tip: `${name} ${navaid}` }) } })),
});

/** The mission's points without a later one of a name at the same place. */
export function oncePerName(waypoints) {
  const kept = new Map(); // NAME -> the points kept
  return waypoints.filter((w) => {
    if (!w.name) return true;
    const same = kept.get(w.name.toUpperCase()) ?? [];
    if (same.some(k => haversineM(k.lat, k.lon, w.lat, w.lon) <= APART_M)) return false;
    kept.set(w.name.toUpperCase(), [...same, w]);
    return true;
  });
}
