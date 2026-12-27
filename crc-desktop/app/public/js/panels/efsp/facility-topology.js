'use strict';

// The client's Facility directory (docs/wip/DES-ROLES.md §4.7, ruling 2a): the snapshot's `facilityTopology`, kept as
// the wire sends it. There is no seed and no static table: before the first snapshot every question answers empty or
// null, and nothing is offered. A leaf module: it imports nothing.
//
// An entry as kept here is `{ facilityId, displayOrder, positions: [{ positionId, role, sections, mayCreate, mayFile, startsAirborne }] }`
// (the last four are the strip panel's: crc-sync facility/wire-topology.js), each with the `maps` it works on (`{ type, field?, at?, ends? }`,
// the one that opens first) and the `panels` that open instead, and with the `airports` its Positions work
// (`{ field, positions }`), the `ships` they work (`{ ship, at, positions }`), `combines`: whether its Positions are sectors that must hang together, and the `decks` of its ships.

let _entries = [];
let _home = new Map(); // positionId -> its position entry, with its facilityId
let _received = false; // a snapshot's `facilityTopology` arrived (even an empty one)

const _list = (v) => (Array.isArray(v) ? v : []);

const _position = (p) => ({
  positionId: p.positionId, role: typeof p.role === 'string' ? p.role : null,
  sections: _list(p.sections), mayCreate: p.mayCreate === true, mayFile: p.mayFile === true, startsAirborne: p.startsAirborne === true, maps: _list(p.maps), panels: _list(p.panels),
});

function _entry(raw) {
  return {
    facilityId: raw.facilityId,
    displayOrder: raw.displayOrder,
    airports: _list(raw.airports),
    ships: _list(raw.ships),
    combines: !!raw.combinesWith,
    decks: raw.decks ?? {},
    positions: _list(raw.positions).filter(p => p && typeof p.positionId === 'string').map(_position),
  };
}

/**
 * Replaces the directory with the snapshot's `facilityTopology`. An array (even an empty one) is a received directory;
 * anything else (null: a test reset) empties it and makes hasTopology() false again.
 */
export function setFacilityTopology(list) {
  _received = Array.isArray(list);
  _entries = _list(list).filter(e => e && typeof e.facilityId === 'string').map(_entry).sort((a, b) => a.displayOrder - b.displayOrder);
  _home = new Map();
  for (const e of _entries) for (const p of e.positions) _home.set(p.positionId, { ...p, facilityId: e.facilityId });
}

/** Has a snapshot's `facilityTopology` been received (since the last reset)? */
export function hasTopology() { return _received; }

/** What a ship's flight deck looks like and where its places are (crc-sync flight/ship/deck/plans/), or null: nobody works it here. */
export const deckOfShip = (ship) => _entries.find(e => Object.hasOwn(e.decks, ship))?.decks[ship] ?? null;

/** The Facilities, in display order. */
export function facilityIds() { return _entries.map(e => e.facilityId); }

/** The Facilities whole, in display order. */
export function facilityTopology() { return [..._entries]; }

const _entryOf = (facilityId) => _entries.find(e => e.facilityId === facilityId) || null;

/** The Position ids of a Facility, in its order ([] for a Facility the directory does not name). */
export function positionsOf(facilityId) {
  const e = _entryOf(facilityId);
  return e ? e.positions.map(p => p.positionId) : [];
}

/** Must the Positions one controller holds there hang together (crc-sync positions/connected.js)? */
export function combinesNeighbours(facilityId) { return _entryOf(facilityId)?.combines === true; }

/** The Facility a Position belongs to, or null for a Position the directory does not name. */
export function facilityOfPosition(positionId) {
  const h = positionId ? _home.get(positionId) : null;
  return h ? h.facilityId : null;
}

/** A Position's role, or null for a Position the directory does not name. */
export function roleOf(positionId) {
  const h = positionId ? _home.get(positionId) : null;
  return h ? h.role : null;
}

/** The names of a Position's strip sections, in the order it lists them ([] for one the directory does not name). */
export function sectionsOf(positionId) { return [...(_home.get(positionId)?.sections ?? [])]; }

/** May this Position make a strip by hand? */
export function mayCreate(positionId) { return _home.get(positionId)?.mayCreate === true; }

/** May this Position file a stereo flight plan (crc-sync docs/wip/DES-STEREO.md §5)? */
export function mayFile(positionId) { return _home.get(positionId)?.mayFile === true; }

/** Does a strip made at this Position start in the air? */
export function startsAirborne(positionId) { return _home.get(positionId)?.startsAirborne === true; }

/** The maps a Position works on, the one that opens first ([] for a Position the directory does not name). */
export function mapsOf(positionId) { return [...(_home.get(positionId)?.maps ?? [])]; }

/** The panels that open with a Position, in place of its first map ([]: that map opens). */
export function panelsOf(positionId) { return [...(_home.get(positionId)?.panels ?? [])]; }

/** Where an airfield is and its runway ends, `{ at, ends }`, as a map of it was sent; null when no Position has one. */
export function groundOf(field) {
  for (const { maps } of _home.values()) { const map = maps.find(m => m.field === field); if (map) return { at: map.at ?? null, ends: _list(map.ends) }; }
  return null;
}

/** Is the Facility a ship's own? */
export function worksShips(facilityId) { return (_entryOf(facilityId)?.ships.length ?? 0) > 0; }

/** The Positions that work a ship. */
export const positionsOfShip = (ship) => _entries.flatMap(e => e.ships.filter(s => s.ship === ship).flatMap(s => s.positions));

/** The Positions of a Facility with this role, in the Facility's order (a list: several may share one). */
export function positionsWithRole(facilityId, role) {
  const e = _entryOf(facilityId);
  return e ? e.positions.filter(p => p.role === role).map(p => p.positionId) : [];
}
