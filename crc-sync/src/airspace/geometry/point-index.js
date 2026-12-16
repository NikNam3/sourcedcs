'use strict';

// The named points a typed or filed route may use (docs/adr/0128 §5, H152): the DCS mission's nav points, its airports by ICAO
// and the fixes of the theater's routes. Names in upper case, the first of a name wins. Pure.

const keyOf = (name) => String(name ?? '').trim().toUpperCase();

function byName(points, nameOf) {
  const out = new Map();
  for (const p of points ?? []) {
    const key = keyOf(nameOf(p));
    if (key && Number.isFinite(p.lat) && Number.isFinite(p.lon) && !out.has(key)) out.set(key, { lat: p.lat, lon: p.lon });
  }
  return out;
}

/**
 * @param {{ waypoints?: object[], airports?: object[] }|null} missionData
 * @param {{ name: string, lat: number, lon: number }[]} routeFixes
 * @returns {{ navPoints: Map, airports: Map, routeFixes: Map }} name -> `{ lat, lon }`
 */
const buildPointIndex = (missionData, routeFixes) => ({
  navPoints: byName(missionData?.waypoints, p => p.name),
  airports: byName(missionData?.airports, p => p.icao),
  routeFixes: byName(routeFixes, p => p.name),
});

module.exports = { buildPointIndex };
