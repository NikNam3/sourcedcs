'use strict';

// Who owns the airspace over a field (V26-PLAN-PICKUPS §4.1 step 2, ADR 0191; the human's Q1: "as the FAA"): the
// facility with jurisdiction over the airspace an IFR departure climbs into gives its clearance (JO 7110.65 4-3-4; AIM
// 5-2-3: the Chart Supplement names that facility per airport, which a file's `planFields` stays the explicit entry for).
//   ownerOf(icao)  'unknown'          not judged yet: no mission loaded, or no theater / no areas (the caller waits)
//                  null               the loaded mission has no such field (ZZZZ, a typo), or nobody owns the airspace
//                                     over it up to 18,000 ft MSL
//                  { positionId }     the one owner Position, of any role (routing.js turns a tower's into its AP; an approach whose area holds the field,
//                                     else the Center of the FIR)
//                  { several: [ids] } several owners at the first height that names any (never a first match)
// The search **(local, ADR 0191)**: the field's position and elevation from the loaded mission, the airspace reader's
// `jurisdictionAt` at the field elevation, then every 1,000 ft above it up to 18,000 ft MSL (the floor of Class A, 14 CFR
// 71.33); the first height whose area names owners answers (Class G is nobody's, AIM 3-3-1: the reader answers null).
// Owners the facility files do not know are not owners. An answer is kept until `stamp()` (the mission and the areas'
// version) moves, as the plan tick asks once a second per plan; 'unknown' is never kept. Pure over its deps.

const FT_PER_M = 3.28084;
const STEP_FT = 1000;
const TOP_FT = 18000;

const sameStamp = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * @param {{ fieldAt: (icao: string) => { lat: number, lon: number, elevM: number }|null, jurisdictionAt: (point) =>
 *   { positionIds: string[] }|null, ready: () => boolean, isPosition: (id: string) => boolean, stamp?: () => any[] }} deps
 *   `fieldAt` the loaded mission's airport by ICAO (null: none); `ready` false while the mission or the areas are not
 *   known; `stamp` what the answers depend on (none: nothing is kept)
 * @returns {{ ownerOf(icao: string): 'unknown'|null|{ positionId: string }|{ several: string[] } }}
 */
function createFieldOwner({ fieldAt, jurisdictionAt, ready, isPosition, stamp = null }) {
  if (![fieldAt, jurisdictionAt, ready, isPosition].every(f => typeof f === 'function')) {
    throw new Error('createFieldOwner: needs fieldAt, jurisdictionAt, ready, isPosition');
  }
  const kept = new Map();
  let keptAt = null;

  function ownersAt(field, altFt) {
    const zone = jurisdictionAt({ lat: field.lat, lon: field.lon, altFt });
    // a field stays where it is while a ship passes: the fixed area under hers answers (docs/adr/0222)
    return ((zone?.under ?? zone)?.positionIds ?? []).filter(isPosition);
  }

  function ownerOf(icao) {
    if (!ready()) return 'unknown';
    if (!stamp) return search(icao);
    const now = stamp();
    if (!sameStamp(now, keptAt)) { kept.clear(); keptAt = now; }
    if (!kept.has(icao)) kept.set(icao, search(icao));
    return kept.get(icao);
  }

  function search(icao) {
    const field = fieldAt(icao);
    if (!field || ![field.lat, field.lon].every(Number.isFinite)) return null;
    const elevFt = Number.isFinite(field.elevM) ? Math.round(field.elevM * FT_PER_M) : 0;
    for (let altFt = elevFt; altFt <= TOP_FT; altFt += STEP_FT) {
      const owners = ownersAt(field, altFt);
      if (owners.length === 1) return { positionId: owners[0] };
      if (owners.length > 1) return { several: owners };
    }
    return null;
  }

  return { ownerOf };
}

/**
 * The loaded mission's airport with the ICAO code, as field-owner reads it (the mission picture's `airports`, each
 * `{ lat, lon, elev (m), icao }`), or null.
 */
function missionFieldAt(missionData, icao) {
  const ap = (missionData?.airports ?? []).find(a => a.icao && a.icao === icao);
  return ap ? { lat: ap.lat, lon: ap.lon, elevM: ap.elev } : null;
}

module.exports = { createFieldOwner, missionFieldAt, FT_PER_M, TOP_FT };
