'use strict';

// Who a track is for CA/MCI, and where an MCI is let through (docs/adr/0118; lifted from conflict-alert.js and
// app/monitors.js).
//
// TRACKED: a track bound to a flight that alerts as tracked (P/CG: a "known IFR or VFR aircraft"). A VFR flight whose
// clearance has no beacon code is not on flight following (live test 2026-11-14): it squawks 1200, gets no radar
// service, and alerts as UNTRACKED even when bound. Its group is its flight (`F:<id>`), a MARSA relation's (`M:<id>`) or
// the carrier's (`CV`, docs/adr/0156): two tracks of one group never alert against each other (inhibits.js, Task 4).
//
// FORMATION MEMBERS (docs/adr/0118, ours): an unbound target within `formationLateralNm` and `formationVerticalFt` of a
// tracked flight with `flightSize > 1` is taken as one of its members (the nearest, at most `flightSize - 1`). H207
// removes this recognition in favour of the `formation` relation (Task 4).
//
// MCI (JO 7210.3EE para 12-6-12 b/d, 8-2-5 b): shown at an ATC Position only where its Facility does not inhibit it and
// the intruder is above the Facility's base altitude (`mciFloorFt`); never for an intruder inside Class D (STARS adapts
// CA/MCI inhibit areas over an airport's surface area: the tower's Class D is that area here).

const { toLocal, TRACKED, MEMBER, UNTRACKED, AIRBORNE_CATEGORIES, M_PER_NM, FT_PER_M } = require('./conflict');
const { indicatedAltFt } = require('../altimetry');

/**
 * The formation members among the untracked tracks: each tracked flight with `size > 1` claims the nearest untracked
 * airborne tracks within reach of its own track, at most `size - 1`; a track two leads could claim goes to the nearer.
 * @param {object[]} tracks every airborne track
 * @param {Map<object, {flightId:string, group:string, size:number}>} leads the tracked ones
 * @returns {Map<object, {flightId:string, group:string, lead:object}>}
 */
function formationMembers(tracks, leads, cfg) {
  const lateralM = (cfg.formationLateralNm ?? 1) * M_PER_NM;
  const verticalM = (cfg.formationVerticalFt ?? 1000) / FT_PER_M;
  const candidates = [];
  for (const [lead, info] of leads) {
    if (!(info.size > 1)) continue;
    for (const t of tracks) {
      if (t === lead || leads.has(t) || !AIRBORNE_CATEGORIES.has(t.category)) continue;
      if (!Number.isFinite(t.alt) || !Number.isFinite(lead.alt) || Math.abs(t.alt - lead.alt) > verticalM) continue;
      const d = toLocal(t, lead);
      const dist = Math.hypot(d.x, d.y);
      if (dist <= lateralM) candidates.push({ track: t, lead, dist });
    }
  }
  candidates.sort((x, y) => x.dist - y.dist);
  const members = new Map();
  const claimed = new Map();
  for (const { track, lead, dist } of candidates) {
    if (members.has(track)) continue;
    const info = leads.get(lead);
    const n = claimed.get(lead) || 0;
    if (n >= info.size - 1) continue;
    claimed.set(lead, n + 1);
    members.set(track, { flightId: info.flightId, group: info.group, lead, dist });
  }
  return members;
}

/**
 * The role of every track this tick, or null when no `trackedFlights` is injected (the geometry alone, for tests).
 * @returns {Map<object, {role:string, group:string|null, flightId?:string}>|null}
 */
function conflictRoles(tracks, deps, cfg) {
  const { trackedFlights, activeMarsaFor, flightSizeOf, isCarrierFlight, alertsAsTracked } = deps;
  if (!trackedFlights) return null;
  const flights = trackedFlights();
  const leads = new Map();
  for (const t of tracks) {
    const flightId = flights.get(String(t.id));
    if (!flightId) continue;
    if (alertsAsTracked && !alertsAsTracked(flightId)) continue;
    const relation = activeMarsaFor ? activeMarsaFor(flightId) : null;
    const group = isCarrierFlight && isCarrierFlight(flightId) ? 'CV' : relation ? `M:${relation.marsaId}` : `F:${flightId}`;
    leads.set(t, { flightId, group, size: flightSizeOf ? flightSizeOf(flightId) : 1 });
  }
  const members = formationMembers(tracks.filter(t => AIRBORNE_CATEGORIES.has(t.category)), leads, cfg);
  const roles = new Map();
  for (const t of tracks) {
    const lead = leads.get(t);
    const member = members.get(t);
    roles.set(t, lead ? { role: TRACKED, group: lead.group, flightId: lead.flightId }
      : member ? { role: MEMBER, group: member.group, flightId: member.flightId } : { role: UNTRACKED, group: null });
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
 * @param {{facility:object, isAtcPosition:(id:string)=>boolean, terrainStore?:{elevationAt:Function}|null}} deps
 */
function mciShownAtFor({ facility, isAtcPosition, terrainStore = null }) {
  return (intruder, facilityId, positionId) => {
    if (!isAtcPosition(positionId)) return false;
    const mci = facility.getModeCIntruder(facilityId);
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

module.exports = { formationMembers, conflictRoles, mciFloorFt, mciShownAtFor, classDInhibitFor };
