'use strict';

// The client's Facility directory (docs/wip/DES-ROLES.md §4.7, ruling 2a): the snapshot's `facilityTopology`, kept as
// the wire sends it. There is no seed and no static table: before the first snapshot every question answers empty or
// null, and the panels show "connecting" (acting-as-model.js). A leaf module: it imports nothing.
//
// An entry is `{ facilityId, displayOrder, derived, positions: [{ positionId, role, receives }], departureHandoff, arrivalFrom,
// tofiPartners, consolidation, receivers, approachButtons }`. `receives` is the strip types the Position can take as a HANDOFF receipt
// (crc-sync's receipt-bay module); a Position sent without it is a wire error and receives nothing (no fallback). `displayOrder: null` lists a Facility
// last and leaves it out of facilityIds(); `derived: true` marks a derived Facility (RANGES: built from the airspace
// list, never a file), read by isDerivedFacility() (DES-ROLES §4.3, slice 6).

let _entries = [];
let _home = new Map(); // positionId -> { facilityId, role, receives }
let _received = false; // a snapshot's `facilityTopology` arrived (even an empty one)

const _noReceivesWarned = new Set(); // positionIds already warned about: once per Position, not per snapshot

const _list = (v) => (Array.isArray(v) ? v : []);

/** A Position's `receives`, or null (a wire error, warned once per Position: it is offered no HANDOFF). */
function _receives(p) {
  if (Array.isArray(p.receives)) return p.receives.filter(t => typeof t === 'string');
  if (!_noReceivesWarned.has(p.positionId)) {
    _noReceivesWarned.add(p.positionId);
    console.warn(`facilityTopology: ${p.positionId} has no receives; it is offered no HANDOFF`);
  }
  return null;
}
const _map = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function _entry(raw) {
  return {
    facilityId: raw.facilityId,
    displayOrder: Number.isFinite(raw.displayOrder) ? raw.displayOrder : null,
    derived: raw.derived === true,
    positions: _list(raw.positions).filter(p => p && typeof p.positionId === 'string')
      .map(p => ({
        positionId: p.positionId, role: typeof p.role === 'string' ? p.role : null,
        receives: _receives(p),
      })),
    departureHandoff: _map(raw.departureHandoff),
    arrivalFrom: _map(raw.arrivalFrom),
    tofiPartners: _map(raw.tofiPartners),
    consolidation: _map(raw.consolidation),
    receivers: _map(raw.receivers),
    approachButtons: _map(raw.approachButtons),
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
  for (const e of _entries) for (const p of e.positions) _home.set(p.positionId, { facilityId: e.facilityId, role: p.role, receives: p.receives });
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

/** May a Position take a HANDOFF of a `stripType` Strip (its `receives`)? False for one sent without `receives`. */
export function receivesStripType(positionId, stripType) {
  const h = positionId ? _home.get(positionId) : null;
  return !!(h && h.receives && h.receives.includes(stripType));
}

/** The Positions of a Facility with this role, in the Facility's order (a list: several may share one). */
export function positionsWithRole(facilityId, role) {
  const e = _entryOf(facilityId);
  return e ? e.positions.filter(p => p.role === role).map(p => p.positionId) : [];
}

const _at = (positionId) => ({ facilityId: facilityOfPosition(positionId), positionId });
const _known = (t) => t.facilityId !== null;

function _departureTargets(positionId) {
  const e = _entryOf(facilityOfPosition(positionId));
  const v = e ? e.departureHandoff[positionId] : undefined;
  return (Array.isArray(v) ? v : v ? [v] : []).map(_at).filter(_known);
}

/** Every Position whose `arrivalFrom` names `positionId`: Facilities in display order, each in its `positions` order (the server's, not the keys'). */
function _arrivalTargets(positionId) {
  const out = [];
  for (const e of _entries) {
    for (const { positionId: p } of e.positions) {
      const from = e.arrivalFrom[p];
      if (Array.isArray(from) && from.includes(positionId)) out.push({ facilityId: e.facilityId, positionId: p });
    }
  }
  return out;
}

/**
 * Where a HANDOFF by `positionId` may go, as `{ facilityId, positionId }[]` (the server's rule, DES-ROLES §4.2a):
 * 'DEPARTURE' its own Facility's `departureHandoff`; 'ARRIVAL' every Position whose `arrivalFrom` names it, in
 * Facility display order then file order; 'BOTH' the union, departure targets first, no duplicates. Anything else: [].
 */
export function handoffTargetsFor(positionId, direction) {
  if (!positionId) return [];
  const dep = direction === 'DEPARTURE' || direction === 'BOTH' ? _departureTargets(positionId) : [];
  const arr = direction === 'ARRIVAL' || direction === 'BOTH' ? _arrivalTargets(positionId) : [];
  const out = [];
  for (const t of [...dep, ...arr]) if (!out.some(o => o.positionId === t.positionId)) out.push(t);
  return out;
}

/** The TOFI counterparts of a Position, as `{ facilityId, positionId }[]` ([] when it has none). */
export function tofiPartnersOf(positionId) {
  const e = _entryOf(facilityOfPosition(positionId));
  const v = e ? e.tofiPartners[positionId] : undefined;
  return (Array.isArray(v) ? v : []).map(_at).filter(_known);
}

/** The Positions offered `positionId`'s hat when it is unstaffed, in the file's order (crc-sync docs/adr/0110); [] for none. */
export function consolidationOf(positionId) {
  const e = _entryOf(facilityOfPosition(positionId));
  const v = e ? e.consolidation[positionId] : undefined;
  return Array.isArray(v) ? v.filter(id => typeof id === 'string') : [];
}

/**
 * The order a role is fed in a Facility: the `alternate` list its `receivers` give that role (crc-sync's
 * facility-directory feedOrder: the carrier's approach lanes, DES-ROLES §4.3a), or null when none does. Several different
 * lists are a wire error (the server refuses such a file at start-up): null, never the first.
 */
export function feedOrder(facilityId, role) {
  const e = _entryOf(facilityId);
  if (!e) return null;
  const lists = new Set();
  for (const byRole of Object.values(e.receivers)) {
    const entry = byRole && byRole[role];
    if (entry && Array.isArray(entry.alternate)) lists.add(JSON.stringify(entry.alternate.filter(id => typeof id === 'string')));
  }
  return lists.size === 1 ? JSON.parse([...lists][0]) : null;
}

/** A carrier Facility's approach buttons, `{ <lane Position>: number }` ({} for any other Facility). */
export function approachButtonsOf(facilityId) {
  const e = _entryOf(facilityId);
  return e ? { ...e.approachButtons } : {};
}
