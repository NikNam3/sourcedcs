'use strict';

// Who sees what of departure releases (crc-sync docs/adr/0174, DES-RELEASE-2 §3.7). Pure: the caller passes the store's
// records, the Position records, the topology's hat lists and who "I" am. The server decides every release; this only
// decides where its records are drawn. Rules read the wire's Position lists (`releasePositions`, `towerPositions`) and
// roles, never a Position id.

const OPEN_STATES = ['OPEN', 'HOLD'];
const LINE_STATES = ['RELEASED', 'RELEASE_TIME'];
const _has = (list, positionId) => (list || []).some(p => p && p.positionId === positionId);

/**
 * The controller holding a Position: its Primary, else the Primary of the first staffed Position on its hat list
 * (crc-sync position-store.js `consolidatedAt`, docs/adr/0110). null for nobody.
 * @param {string} positionId
 * @param {{positionOf:(id:string)=>object|null, consolidationOf:(id:string)=>string[]}} deps
 */
export function controllerAt(positionId, { positionOf, consolidationOf }) {
  const primaryOf = (id) => { const p = positionOf(id); return p && p.primary && p.primary.controllerId ? p.primary.controllerId : null; };
  const direct = primaryOf(positionId);
  if (direct) return direct;
  for (const id of consolidationOf(positionId) || []) { const c = primaryOf(id); if (c) return c; }
  return null;
}

/**
 * §3.7 last row: an airfield's switch row shows at its release Position `positionId` only while some tower Position of
 * the field is held by another controller. One controller with the whole stack sees no row.
 */
export function showsSwitchRow(airfield, positionId, selfId, deps) {
  if (!airfield || !_has(airfield.releasePositions, positionId)) return false;
  return (airfield.towerPositions || []).some(t => { const c = controllerAt(t.positionId, deps); return !!c && c !== selfId; });
}

/** The airfields `positionId` releases for, in the wire's order. */
export function airfieldsReleasedAt(airfields, positionId) {
  return (airfields || []).filter(a => _has(a.releasePositions, positionId));
}

/** The requests that are cards at `positionId` (OPEN, HOLD, and any line it reopened), oldest first. */
export function cardsAt(requests, positionId, reopened = new Set()) {
  return (requests || []).filter(r => _has(r.releasePositions, positionId)
    && (OPEN_STATES.includes(r.state) || (LINE_STATES.includes(r.state) && reopened.has(r.flightDataId))))
    .sort((a, b) => a.requestedAt - b.requestedAt);
}

/** The requests that are lines "Released, not yet airborne" at `positionId`, newest answer first. */
export function linesAt(requests, positionId, reopened = new Set()) {
  return (requests || []).filter(r => _has(r.releasePositions, positionId) && LINE_STATES.includes(r.state) && !reopened.has(r.flightDataId))
    .sort((a, b) => ((b.answer && b.answer.at) || 0) - ((a.answer && a.answer.at) || 0));
}

/** How many requests wait for an answer at `positionId` (OPEN only: a HOLD has been answered). The Bay tab's count. */
export function waitingAt(requests, positionId) {
  return (requests || []).filter(r => r.state === 'OPEN' && _has(r.releasePositions, positionId)).length;
}

/**
 * The Bays a release Position's release section mounts on: its departures Bays (the Bay its departures arrive in,
 * `impliesState: 'HANDED_OFF'`, not an overflight Bay), else its first Bay. [] when it releases for no airfield.
 */
export function releaseBaysOf(bays, positionId, airfields) {
  if (!airfieldsReleasedAt(airfields, positionId).length) return [];
  const own = (bays || []).filter(b => b.positionId === positionId);
  const departures = own.filter(b => b.impliesState === 'HANDED_OFF' && !b.holdsStripType);
  return departures.length ? departures : own.slice(0, 1);
}

/** Is `bay` one a release section mounts on? */
export function isReleaseBay(bay, bays, airfields) {
  return !!bay && releaseBaysOf(bays, bay.positionId, airfields).some(b => b.bayId === bay.bayId);
}

/**
 * The airfields whose switch change is told to this controller (DES-RELEASE-2 §3.2, H189): it acts at a tower Position
 * or a CD-role Position of the field's Facility, and at none of its release Positions (who set it, or sees the row).
 */
export function noticeAudience(airfield, acting, { roleOf, positionsWithRole, cdRole }) {
  if (!airfield) return false;
  if ((acting || []).some(id => _has(airfield.releasePositions, id))) return false;
  const tower = (airfield.towerPositions || []).map(t => t.positionId);
  const cds = positionsWithRole(airfield.facilityId, cdRole);
  return (acting || []).some(id => tower.includes(id) || (cds.includes(id) && roleOf(id) === cdRole));
}
