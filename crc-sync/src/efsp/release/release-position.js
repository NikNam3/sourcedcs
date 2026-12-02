'use strict';

// Who releases a departure, and whether one controller holds both ends (docs/adr/0174, DES-RELEASE-2 §3.1, §3.7).
//
// The release Position of a departure is the Position its Strip goes to after DEPARTED, seen from the tower Position (the
// LC role) that would clear it for takeoff: the Facility's receiver of the AP role (`receiverFor`, docs/adr/0172 §3), or
// when the Facility has none, the topology's cross-Facility `departureHandoff` (DES-ROLES §4.6). Several candidates are all
// release Positions: the request shows on every one and the first answer settles it. Never a literal, never the first found.
//
// A tower Position and a release Position are held together when one controller is Primary at both, a Position that is
// unstaffed counting as held by whoever is Primary at the Position covering it (`consolidatedAt`: its hat-taker or its
// hand-back target, docs/adr/0110), as self-held.js counts it for a handoff. That is §3.3 rule 1, the whole-stack case.

const { ROLES } = require('../authority/roles');

const key = (p) => `${p.facilityId}/${p.positionId}`;
function _dedupe(list) {
  const seen = new Set();
  return list.filter(p => (seen.has(key(p)) ? false : (seen.add(key(p)), true)));
}

/**
 * @param {object} deps
 * @param {object} deps.facilityConfig facility-config.js
 * @param {Map<string, {positionStore:object, rules:object}>} deps.facilities every Facility (read when asked)
 */
function createReleasePositions({ facilityConfig, facilities }) {
  const storeOf = (facilityId) => { const f = facilities.get(facilityId); return f ? f.positionStore : null; };

  /** The field a Facility's tower works, from its runway inventory: `{ airportIcao, runwayEnds }`, or null. */
  function airfieldOf(facilityId) {
    const rs = facilityConfig.getFacilityConfig(facilityId).runwayStatus;
    if (!rs || !rs.airportIcao || !facilityConfig.positionsWithRole(facilityId, ROLES.LC).length) return null;
    return { airportIcao: rs.airportIcao, runwayEnds: (rs.runways || []).flatMap(r => r.ends || []) };
  }

  /** The Facility's tower Positions (the LC role), `{facilityId, positionId}[]`. */
  function towerPositionsOf(facilityId) {
    return facilityConfig.positionsWithRole(facilityId, ROLES.LC).map(positionId => ({ facilityId, positionId }));
  }

  /** The release Positions for a departure cleared for takeoff by `towerPositionId` (§3.1). */
  function releasePositionsFrom(facilityId, towerPositionId) {
    const r = facilityConfig.receiverFor(facilityId, towerPositionId, ROLES.AP);
    if (r) {
      const ids = r.positionId ? [r.positionId] : (r.choices || r.alternate || []);
      return ids.map(positionId => ({ facilityId, positionId }));
    }
    const f = facilities.get(facilityId);
    const targets = f ? f.rules.handoffTargets(towerPositionId, 'DEPARTURE') : [];
    return targets.map(t => ({ facilityId: t.facilityId, positionId: t.positionId }));
  }

  /** The tower Positions that would clear this Strip for takeoff: its owner once LC has it, else every LC of the Facility. */
  function towersOfStrip(facilityId, strip) {
    if (strip && strip.ownerPositionId && facilityConfig.roleOf(strip.ownerPositionId) === ROLES.LC) return [{ facilityId, positionId: strip.ownerPositionId }];
    return towerPositionsOf(facilityId);
  }

  function releasePositionsOfStrip(facilityId, strip) {
    return _dedupe(towersOfStrip(facilityId, strip).flatMap(t => releasePositionsFrom(facilityId, t.positionId)));
  }

  /** Every release Position of the Facility's field: of any of its tower Positions. */
  function releasePositionsOfAirfield(facilityId) {
    return _dedupe(towerPositionsOf(facilityId).flatMap(t => releasePositionsFrom(facilityId, t.positionId)));
  }

  /** Staffed, or covered by a staffed Position (guide §4.5): someone can answer there. */
  function isPresent(p) {
    const store = storeOf(p.facilityId);
    return !!store && (store.isStaffed(p.positionId) || !!store.consolidatedAt(p.positionId));
  }

  /** The controller who holds `p`: its Primary, or the Primary of the Position covering it; null for nobody. */
  function controllerAt(p) {
    const store = storeOf(p.facilityId);
    if (!store) return null;
    const primary = store.primaryOf(p.positionId);
    if (primary) return primary;
    const cover = store.consolidatedAt(p.positionId);
    if (!cover) return null;
    const coverStore = storeOf(facilityConfig.facilityOf(cover));
    return coverStore ? coverStore.primaryOf(cover) : null;
  }

  function heldTogether(a, b) {
    const c = controllerAt(a);
    return !!c && c === controllerAt(b);
  }

  /** §3.3 rule 1: every tower Position that would clear the Strip is held by a controller who also holds a release Position of it. */
  function selfHeld(facilityId, strip) {
    const towers = towersOfStrip(facilityId, strip);
    if (!towers.length) return false;
    return towers.every(t => releasePositionsFrom(facilityId, t.positionId).some(r => heldTogether(t, r)));
  }

  /** Is `positionId` (at `facilityId`) one of `list`? */
  function isReleasePositionOf(list, facilityId, positionId) {
    return (list || []).some(p => p.facilityId === facilityId && p.positionId === positionId);
  }

  return {
    airfieldOf, towerPositionsOf, releasePositionsFrom, releasePositionsOfStrip, releasePositionsOfAirfield,
    isPresent, controllerAt, heldTogether, selfHeld, isReleasePositionOf,
  };
}

module.exports = { createReleasePositions };
