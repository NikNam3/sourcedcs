'use strict';

// A carrier LAUNCH meets its ATO MISSION line (docs/adr/0109, decisions H109).
//
// The ATO import puts every mission line, carrier-based or not, on the importing TAC_C2 Position's Facility (ADR 0071,
// DES-ROLES §4.3a: any number of tactical Facilities). A launch
// Strip is a MARSHAL Strip in LAUNCH, made by CV_MARSHAL (ADR 0064/0074) with no ATO in sight, so
// without this the flight would be a second flight with a second Mode 3/A and none of the line's
// plan, MARSA or military Blocks. L14's ATO-first direction for OPS is a picker in the client that
// sends `flightDataId`; the Marshal has no picker, so the server does the same join: by callsign,
// and only when it is unambiguous (two lines with one callsign are an answer the Marshal gives by
// binding explicitly, ADR 0046). With several carriers, a line that names a hull (`ato.carrier.hullId`, docs/adr/0109) waits
// for that carrier's launch only; a line that names none may launch from any carrier, as before.

function _callsignOf(seed) {
  const c = seed && seed.callsign;
  return typeof c === 'string' ? c.trim().toUpperCase() : '';
}

/**
 * The flight an ATO tasked whose callsign this new launch carries, when exactly one qualifies:
 * an ATO-tasked flight (`flightData.ato`) with a live MISSION Strip on any Board and no other live
 * Strip anywhere (a flight already filed or already launched is not "waiting for its launch"), whose line names this
 * Board's carrier hull or no hull.
 *
 * @param {object} ctx a Board op context (flightDataStore, rules.facilityIds, rules.peerBoard, rules.liveStripsForFlightData,
 *   rules.carrierHullId)
 * @param {{callsign?:string}} seed the op's `flightData`
 * @returns {object|null} the flight data to bind, or null
 */
function atoFlightForLaunch(ctx, seed) {
  const wanted = _callsignOf(seed);
  const rules = ctx && ctx.rules;
  if (!wanted || !rules || typeof rules.peerBoard !== 'function' || typeof rules.liveStripsForFlightData !== 'function' || typeof rules.facilityIds !== 'function') return null;
  const ownHull = typeof rules.carrierHullId === 'function' ? rules.carrierHullId() : null;
  const missionLines = new Map(); // flightDataId -> live MISSION Strips, on every Board
  for (const facilityId of rules.facilityIds()) {
    const board = rules.peerBoard(facilityId);
    if (!board) continue;
    for (const s of board.getAll()) {
      if (s.stripType !== 'MISSION' || s.state === 'DROPPED') continue;
      missionLines.set(s.flightDataId, (missionLines.get(s.flightDataId) || 0) + 1);
    }
  }
  const hits = [];
  for (const [flightDataId, lines] of missionLines) {
    const f = ctx.flightDataStore.getFlightData(flightDataId);
    if (!f || !f.ato || !f.identity || f.identity.callsign !== wanted) continue;
    const named = f.ato.carrier && f.ato.carrier.hullId;
    if (named && named !== ownHull) continue; // another carrier's line
    if (rules.liveStripsForFlightData(flightDataId) !== lines) continue; // something else is live on it
    hits.push(f);
  }
  return hits.length === 1 ? hits[0] : null;
}

module.exports = { atoFlightForLaunch };
