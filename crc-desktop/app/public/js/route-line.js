'use strict';

// The selected strip's route as a line on the map: its names looked up among the mission's navpoints and airports.
// An airway or a fix the mission does not have is left out: there is nothing to draw it against.

/**
 * @param {string[]} names the departure, the way, the destination
 * @param {{ waypoints?: object[], airports?: object[] }|null} mission
 * @returns {object} a FeatureCollection: one line, or nothing with fewer than two places known
 */
export function routeLine(names, mission) {
  const places = new Map();
  const add = (name, p) => { if (name && p.lat != null && p.lon != null) places.set(name.toUpperCase(), [p.lon, p.lat]); };
  for (const w of mission?.waypoints ?? []) add(w.name, w);
  for (const a of mission?.airports ?? []) { add(a.icao, a); add(a.name, a); }
  const coordinates = names.map(n => places.get(n.toUpperCase())).filter(Boolean);
  return { type: 'FeatureCollection',
    features: coordinates.length < 2 ? [] : [{ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: {} }] };
}
