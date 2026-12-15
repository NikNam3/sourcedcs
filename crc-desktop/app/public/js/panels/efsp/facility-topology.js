'use strict';

// The client's Facility directory (docs/wip/DES-ROLES.md §4.7, ruling 2a): the snapshot's `facilityTopology`, kept as
// the wire sends it. There is no seed and no static table: before the first snapshot every question answers empty or
// null, and the panels show "connecting" (acting-as-model.js). A leaf module: it imports nothing.
//
// An entry as kept here is `{ facilityId, displayOrder, derived, positions: [{ positionId, role,
// sections, mayCreate, startsAirborne }] }` (the last three are the strip panel's: crc-sync efsp/facility-topology.js). `displayOrder: null`
// lists a Facility last and leaves it out of facilityIds(); `derived: true` marks a derived Facility (RANGES: built from
// the airspace list, never a file), read by isDerivedFacility() (DES-ROLES §4.3, slice 6). The wire also carries each
// Position's `receives` and the Facility's `consolidation` (crc-sync efsp/facility-topology.js); the Strip HANDOFF, TOFI,
// feed and approach-button reads of them went with the FLIGHT STRIPS panel (state model stage 2, Task 17).

let _entries = [];
let _home = new Map(); // positionId -> its position entry, with its facilityId
let _received = false; // a snapshot's `facilityTopology` arrived (even an empty one)

const _list = (v) => (Array.isArray(v) ? v : []);

const _position = (p) => ({
  positionId: p.positionId, role: typeof p.role === 'string' ? p.role : null,
  sections: _list(p.sections), mayCreate: p.mayCreate === true, startsAirborne: p.startsAirborne === true,
});

function _entry(raw) {
  return {
    facilityId: raw.facilityId,
    displayOrder: Number.isFinite(raw.displayOrder) ? raw.displayOrder : null,
    derived: raw.derived === true,
    positions: _list(raw.positions).filter(p => p && typeof p.positionId === 'string').map(_position),
  };
}

/** Display order first, derived Facilities (displayOrder null) last; the wire's order breaks ties. */
function _byDisplayOrder(a, b) {
  if (a.displayOrder === null || b.displayOrder === null) return (a.displayOrder === null) - (b.displayOrder === null);
  return a.displayOrder - b.displayOrder;
}

/**
 * Replaces the directory with the snapshot's `facilityTopology`. An array (even an empty one) is a received directory;
 * anything else (null: a test reset) empties it and makes hasTopology() false again.
 */
export function setFacilityTopology(list) {
  _received = Array.isArray(list);
  _entries = _list(list).filter(e => e && typeof e.facilityId === 'string').map(_entry).sort(_byDisplayOrder);
  _home = new Map();
  for (const e of _entries) for (const p of e.positions) _home.set(p.positionId, { ...p, facilityId: e.facilityId });
}

/** Has a snapshot's `facilityTopology` been received (since the last reset)? */
export function hasTopology() { return _received; }

/** The Facilities with a display order, in it (a derived Facility such as RANGES is not one). */
export function facilityIds() { return _entries.filter(e => e.displayOrder !== null).map(e => e.facilityId); }

/** Every Facility of the directory, derived ones last. */
export function allFacilityIds() { return _entries.map(e => e.facilityId); }

const _entryOf = (facilityId) => _entries.find(e => e.facilityId === facilityId) || null;

/** Is this a derived Facility (the wire's `derived: true`)? False for one the directory does not name. */
export function isDerivedFacility(facilityId) {
  const e = facilityId ? _entryOf(facilityId) : null;
  return !!(e && e.derived);
}

/** The Position ids of a Facility, in its order ([] for a Facility the directory does not name). */
export function positionsOf(facilityId) {
  const e = _entryOf(facilityId);
  return e ? e.positions.map(p => p.positionId) : [];
}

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

/** Does a strip made at this Position start in the air? */
export function startsAirborne(positionId) { return _home.get(positionId)?.startsAirborne === true; }

/** The Positions of a Facility with this role, in the Facility's order (a list: several may share one). */
export function positionsWithRole(facilityId, role) {
  const e = _entryOf(facilityId);
  return e ? e.positions.filter(p => p.role === role).map(p => p.positionId) : [];
}
