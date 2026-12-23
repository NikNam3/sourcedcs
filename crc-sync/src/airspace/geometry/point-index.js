'use strict';

// The named points a typed or filed route may use (docs/adr/0128 §5, 0193, H152): the DCS mission's nav points, its airports
// by ICAO, the fixes of the theater's routes and the published points of the AIRAC cycle. Names in upper case, the first
// of a name wins. The one place that decides what a name means: a published name the mission has is the mission's point
// and left out of `published`; one that is a route's fix takes the fix's place. Pure.

const { haversineM } = require('../../geo');

const M_PER_NM = 1852;
const APART_NM = 1;

const keyOf = (name) => String(name ?? '').trim().toUpperCase();

function byName(points, nameOf) {
  const out = new Map();
  for (const p of points ?? []) {
    const key = keyOf(nameOf(p));
    if (key && Number.isFinite(p.lat) && Number.isFinite(p.lon) && !out.has(key)) out.set(key, { lat: p.lat, lon: p.lon });
  }
  return out;
}

/** The published points behind the mission's and the routes', and the mission's away from the published place. */
function publishedOf(points, navPoints, fixes) {
  const published = new Map();
  const apart = [];
  for (const { name, lat, lon, boundary, navaid = null } of points) {
    const key = keyOf(name);
    const mission = navPoints.get(key);
    if (!mission) { published.set(key, { lat, lon, ...fixes.get(key), boundary, navaid }); continue; }
    const nm = haversineM(mission.lat, mission.lon, lat, lon) / M_PER_NM;
    if (nm > APART_NM) apart.push({ name: key, nm });
  }
  return { published, apart };
}

/**
 * @param {{ waypoints?: object[], airports?: object[] }|null} missionData
 * @param {{ name: string, lat: number, lon: number }[]} routeFixes
 * @param {{ name: string, lat: number, lon: number, boundary: boolean, navaid?: string|null }[]} [published] points/published-points.js's
 * @returns {{ navPoints: Map, airports: Map, routeFixes: Map, published: Map, apart: { name: string, nm: number }[] }}
 *   name -> `{ lat, lon }`, in `published` with `boundary` and `navaid`; `apart`: the mission's points more than 1 NM from the
 *   published point of the name
 */
function buildPointIndex(missionData, routeFixes, published = []) {
  const navPoints = byName(missionData?.waypoints, p => p.name);
  const fixes = byName(routeFixes, p => p.name);
  return { navPoints, airports: byName(missionData?.airports, p => p.icao), routeFixes: fixes, ...publishedOf(published, navPoints, fixes) };
}

module.exports = { buildPointIndex };
