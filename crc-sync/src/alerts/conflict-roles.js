'use strict';

// Who a track is for CA/MCI, and where an MCI is let through (docs/adr/0118; lifted from conflict-alert.js and
// app/monitors.js).
//
// TRACKED: a track bound to a flight that alerts as tracked (P/CG: a "known IFR or VFR aircraft"). A VFR flight whose
// clearance has no beacon code is not on flight following (live test 2026-11-14): it squawks 1200, gets no radar
// service, and alerts as UNTRACKED even when bound. MEMBER: a joined formation member's track (inhibits.js), tracked as
// part of its lead's flight. Which tracked pairs are never compared is inhibits.js's `inhibitedPair`.
//
// MCI (JO 7210.3EE para 12-6-12 b/d, 8-2-5 b): shown at an ATC Position only where its Facility does not inhibit it and
// the intruder is above the Facility's base altitude (`mciFloorFt`); never for an intruder inside Class D (STARS adapts
// CA/MCI inhibit areas over an airport's surface area: the tower's Class D is that area here).

const { TRACKED, MEMBER, UNTRACKED, FT_PER_M } = require('./conflict');
const { indicatedAltFt } = require('../altimetry');

/**
 * The role of every track this tick, or null when no `trackedFlights` is injected (the geometry alone, for tests).
 * @returns {Map<object, {role:string, flightId:string|null}>|null}
 */
function conflictRoles(tracks, deps) {
  const { trackedFlights, formationMemberTracks, alertsAsTracked } = deps;
  if (!trackedFlights) return null;
  const flights = trackedFlights();
  const members = formationMemberTracks ? formationMemberTracks() : new Map();
  const tracked = (flightId) => !alertsAsTracked || alertsAsTracked(flightId);
  const roles = new Map();
  for (const t of tracks) {
    const id = String(t.id);
    const own = flights.get(id);
    const lead = members.get(id);
    roles.set(t, own && tracked(own) ? { role: TRACKED, flightId: own }
      : !own && lead && tracked(lead) ? { role: MEMBER, flightId: lead } : { role: UNTRACKED, flightId: null });
  }
  return roles;
}

/**
 * The altitude an MCI intruder must be above for a Facility's setting. AGL: the ground plus the base, the ground taken
 * as sea level where it is not known (ours). MSL: the base, or the ground plus `highTerrainAglFt` where the ground is
 * known to be above the base (para 8-2-5 b's "1,500 AGL").
 * @param {{baseAltitudeFt:number, reference:'AGL'|'MSL', highTerrainAglFt:number|null}} mci
 * @param {number|null} groundFt
 */
function mciFloorFt(mci, groundFt) {
  if (mci.reference === 'AGL') return (groundFt ?? 0) + mci.baseAltitudeFt;
  return mci.highTerrainAglFt != null && groundFt != null && groundFt > mci.baseAltitudeFt ? groundFt + mci.highTerrainAglFt : mci.baseAltitudeFt;
}

/**
 * Whether an MCI with this intruder is shown at this Position: an ATC Position, MCI not inhibited there, and the
 * intruder above its Facility's base altitude. Where terrain is not known (no cache, docs/adr/0133) the ground is sea
 * level (ours); the high-terrain rule applies only where it is known.
 * @param {{directory:object, isAtcPosition:(id:string)=>boolean, terrainStore?:{elevationAt:Function}|null}} deps
 */
function mciShownAtFor({ directory, isAtcPosition, terrainStore = null }) {
  return (intruder, facilityId, positionId) => {
    if (!isAtcPosition(positionId)) return false;
    const mci = directory.modeCIntruderOf(facilityId);
    if (mci.inhibitedPositions.includes(positionId)) return false;
    if (!intruder || !Number.isFinite(intruder.alt)) return false;
    const altFt = intruder.alt * FT_PER_M;
    const groundM = terrainStore && typeof terrainStore.elevationAt === 'function' ? terrainStore.elevationAt(intruder.lon, intruder.lat) : null;
    const groundFt = Number.isFinite(groundM) ? groundM * FT_PER_M : null;
    return altFt > mciFloorFt(mci, groundFt);
  };
}

/**
 * No MCI for an intruder inside Class D. An area's limits are indicated feet (I4).
 * @param {{airspaces:{jurisdictionAt:Function}, weather:()=>object, transitionAltFt:()=>number}} deps
 */
function classDInhibitFor({ airspaces, weather, transitionAltFt }) {
  return (track) => {
    if (!Number.isFinite(track.lat) || !Number.isFinite(track.lon) || !Number.isFinite(track.alt)) return false;
    const altFt = indicatedAltFt(track.alt, weather(), transitionAltFt());
    const j = airspaces.jurisdictionAt({ lat: track.lat, lon: track.lon, altFt });
    return !!j && j.airspaceClass === 'D';
  };
}

module.exports = { conflictRoles, mciFloorFt, mciShownAtFor, classDInhibitFor };
