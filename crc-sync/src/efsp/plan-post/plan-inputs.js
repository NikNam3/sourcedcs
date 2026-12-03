'use strict';

// What plan-decide.js reads off the Boards (DES-V26 §3.3): every posted Strip (its flight data's planRef names it), any
// state, DROPPED included, at every Facility, the callsigns of the live hand-made DEPARTURE Strips per Facility, and
// when the DROPPED hand-made ones were made.
// Strips of an earlier mission session are no posted entries: at the mission reset `unlinkDropped` clears the
// `planRef.stripId` of every DROPPED posted Strip (persisted with the flight data), so a plan in its window posts again
// after the reset and after a restart. gatherPlanInputs only reads.

const { PLAN_PATHS } = require('./plan-fields');
const { toRealMs } = require('./plan-time');
const { normaliseCallsign } = require('./plan-post-rule');
const { resolveTimeChain } = require('../time-chains');

const { SYSTEM_ACTOR: SYSTEM } = require('../plan-ref');
const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

const mapOf = (map, key) => {
  if (!map.has(key)) map.set(key, new Map());
  return map.get(key);
};

/** When a controller last changed the Strip, in wall ms, or null (a system write or none). */
function controllerEditWall(strip, wallNow, missionNow) {
  if (!strip.updatedBy || strip.updatedBy === SYSTEM || !Number.isFinite(strip.updatedAt)) return null;
  return toRealMs(strip.updatedAt, wallNow, missionNow);
}

function entryOf(strip, fd, facilityId, purgeMin, wallNow, missionNow) {
  const timeInputs = fd.timeInputs || {};
  return {
    stripId: strip.stripId, state: strip.state, flightDataId: fd.flightDataId, facilityId, purgeMin,
    planRef: fd.planRef,
    missionDepUtc: timeInputs.flightPlanDepartureUtc ?? null,
    // The P-time the Strip shows (Block 6's chain: a controller's entry over the plan's), which a pinned plan purges by.
    shownDepUtc: resolveTimeChain('departure', fd).valueUtc,
    edctUtc: (fd.assigned && fd.assigned.edctTimeUtc) ?? null,
    lastControllerEditWall: controllerEditWall(strip, wallNow, missionNow),
    planNote: strip.planNote ?? null,
    fields: Object.fromEntries(PLAN_PATHS.map((p) => [p, getPath(fd, p)])),
    provenance: fd.provenance || {},
    takeoffStampedUtc: timeInputs.takeoffStampedUtc ?? null,
  };
}

/**
 * @param {object} d
 * @param {string[]} d.facilityIds
 * @param {(facilityId: string) => object|null} d.boardStoreFor
 * @param {{getFlightData: (id: string) => object|null}} d.flightDataStore
 * @param {(facilityId: string) => number} d.purgeMinOf the Facility's planPurgeMin
 * @param {number} d.wallNow
 * @param {number} d.missionNow
 * @returns {{posted: object[], handMade: Map<string, Set<string>>, handMadeDropped: Map<string, Map<string, number>>,
 *   facilityOf: Map<string, string>}} `handMadeDropped`: per Facility, callsign -> the latest DROPPED hand-made
 *   DEPARTURE's creation in wall ms
 */
function gatherPlanInputs({ facilityIds, boardStoreFor, flightDataStore, purgeMinOf, wallNow, missionNow }) {
  const posted = [];
  const handMade = new Map();
  const handMadeDropped = new Map();
  const facilityOf = new Map();
  for (const facilityId of facilityIds) {
    const board = boardStoreFor(facilityId);
    if (!board) continue;
    let purgeMin = null;
    for (const strip of board.getAll()) {
      const fd = flightDataStore.getFlightData(strip.flightDataId);
      if (!fd) continue;
      if (fd.planRef && fd.planRef.stripId === strip.stripId) {
        if (purgeMin === null) purgeMin = purgeMinOf(facilityId);
        posted.push(entryOf(strip, fd, facilityId, purgeMin, wallNow, missionNow));
        facilityOf.set(strip.stripId, facilityId);
        continue;
      }
      if (strip.stripType !== 'DEPARTURE') continue;
      const callsign = normaliseCallsign(fd.identity && fd.identity.callsign);
      if (!callsign) continue;
      if (strip.state === 'DROPPED') {
        // A posted Strip unlinked at a mission reset is not hand-made. An earlier session's drop is filed by the
        // roll-over sweep (archiver.js), so a DROPPED Strip still on a Board is this session's.
        if (fd.planRef) continue;
        const createdWall = toRealMs(strip.createdAt, wallNow, missionNow);
        if (!Number.isFinite(createdWall)) continue;
        const made = mapOf(handMadeDropped, facilityId);
        if (!(made.get(callsign) >= createdWall)) made.set(callsign, createdWall);
        continue;
      }
      if (!handMade.has(facilityId)) handMade.set(facilityId, new Set());
      handMade.get(facilityId).add(callsign);
    }
  }
  return { posted, handMade, handMadeDropped, facilityOf };
}

/**
 * The mission reset (DES-V26 §3.3): every DROPPED Strip still linked to its plan (the reset's drops and the earlier
 * session's that are not archived yet) is unlinked, `planRef.stripId` null, so its plan posts again.
 * @returns {number} Strips unlinked
 */
function unlinkDropped(facilityIds, boardStoreFor, flightDataStore) {
  let unlinked = 0;
  for (const facilityId of facilityIds) {
    const board = boardStoreFor(facilityId);
    if (!board) continue;
    for (const strip of board.getAll()) {
      if (strip.state !== 'DROPPED') continue;
      const fd = flightDataStore.getFlightData(strip.flightDataId);
      if (!fd || !fd.planRef || fd.planRef.stripId !== strip.stripId) continue;
      const r = flightDataStore.setPlanRef(fd.flightDataId, { stripId: null });
      if (r.ok && r.changed) unlinked += 1;
    }
  }
  return unlinked;
}

module.exports = { gatherPlanInputs, unlinkDropped };
