'use strict';

// The selected strip's route as a line on the map: its names looked up among the mission's airports and navpoints, then the
// published points (crc-sync docs/adr/0192). The first of a name wins, as on the server. An airway or a fix nobody has is
// left out: there is nothing to draw it against.

/**
 * @param {string[]} names the departure, the way, the destination
 * @param {{ waypoints?: object[], airports?: object[] }|null} mission
 * @param {{ name: string, lat: number, lon: number }[]} [published] published-points.js's
 * @returns {object} a FeatureCollection: one line, or nothing with fewer than two places known
 */
export function routeLine(names, mission, published = []) {
  const places = new Map();
  const add = (name, p) => {
    const key = name?.toUpperCase();
    if (key && p.lat != null && p.lon != null && !places.has(key)) places.set(key, [p.lon, p.lat]);
  };
  for (const a of mission?.airports ?? []) { add(a.icao, a); add(a.name, a); }
  for (const p of [...(mission?.waypoints ?? []), ...published]) add(p.name, p);
  const coordinates = names.map(n => places.get(n.toUpperCase())).filter(Boolean);
  return { type: 'FeatureCollection',
    features: coordinates.length < 2 ? [] : [{ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: {} }] };
}
