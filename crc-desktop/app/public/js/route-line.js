'use strict';

// Where a route goes: its names looked up among the mission's airports and navpoints, then the
// published points (crc-sync docs/adr/0193). The first of a name wins, as on the server. An airway or a fix nobody has is
// left out.

/**
 * The route's names that have a place, in order.
 * @returns {{ name: string, lat: number, lon: number }[]}
 */
export function routePlaces(names, mission, published = []) {
  const places = placesOf(mission, published);
  return names.map(name => ({ name, ...places.get(name.toUpperCase()) })).filter(p => p.lat !== undefined);
}

let known = { mission: undefined, published: undefined, places: null }; // both are replaced whole, never changed in place
function placesOf(mission, published) {
  if (known.places && known.mission === mission && known.published === published) return known.places;
  const places = new Map();
  const add = (name, p) => {
    const key = name?.toUpperCase();
    if (key && p.lat != null && p.lon != null && !places.has(key)) places.set(key, { lat: p.lat, lon: p.lon });
  };
  for (const a of mission?.airports ?? []) { add(a.icao, a); add(a.name, a); }
  for (const p of [...(mission?.waypoints ?? []), ...published]) add(p.name, p);
  known = { mission, published, places };
  return places;
}
