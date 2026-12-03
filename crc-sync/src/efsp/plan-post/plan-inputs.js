'use strict';

// What plan-decide.js reads off the Boards (DES-V26 §3.3): every posted Strip (its flight data's planRef names it), any
// state, DROPPED included, at every Facility, and the callsigns of the live hand-made DEPARTURE Strips per Facility.
// Strips of an earlier mission session are left out: `excluded` holds the ids of the Strips that were DROPPED at the
// last mission reset (plan-poster.js onMissionReset), so a plan in its window posts again after the reset. No Strip
// carries a session marker; the archiver's roll-over sweep usually removes those Strips anyway, and the set covers the
// ones it keeps (an uncounted drop) for the life of the process. Reads only.

const { PLAN_PATHS } = require('./plan-fields');
const { toRealMs } = require('./plan-time');
const { normaliseCallsign } = require('./plan-decide');

const SYSTEM = 'system';
const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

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
 * @param {Set<string>} d.excluded stripIds of an earlier mission session; ids no longer on any Board are removed from it
 * @param {number} d.wallNow
 * @param {number} d.missionNow
 * @returns {{posted: object[], handMade: Map<string, Set<string>>, facilityOf: Map<string, string>}}
 */
function gatherPlanInputs({ facilityIds, boardStoreFor, flightDataStore, purgeMinOf, excluded, wallNow, missionNow }) {
  const posted = [];
  const handMade = new Map();
  const facilityOf = new Map();
  const seen = new Set();
  for (const facilityId of facilityIds) {
    const board = boardStoreFor(facilityId);
    if (!board) continue;
    let purgeMin = null;
    for (const strip of board.getAll()) {
      if (excluded.has(strip.stripId)) { seen.add(strip.stripId); continue; }
      const fd = flightDataStore.getFlightData(strip.flightDataId);
      if (!fd) continue;
      if (fd.planRef && fd.planRef.stripId === strip.stripId) {
        if (purgeMin === null) purgeMin = purgeMinOf(facilityId);
        posted.push(entryOf(strip, fd, facilityId, purgeMin, wallNow, missionNow));
        facilityOf.set(strip.stripId, facilityId);
        continue;
      }
      if (strip.state === 'DROPPED' || strip.stripType !== 'DEPARTURE') continue;
      const callsign = normaliseCallsign(fd.identity && fd.identity.callsign);
      if (!callsign) continue;
      if (!handMade.has(facilityId)) handMade.set(facilityId, new Set());
      handMade.get(facilityId).add(callsign);
    }
  }
  for (const id of [...excluded]) if (!seen.has(id)) excluded.delete(id);
  return { posted, handMade, facilityOf };
}

/** The ids of every DROPPED Strip on the Boards now (the mission reset's, and the earlier session's drops). */
function droppedStripIds(facilityIds, boardStoreFor) {
  const ids = [];
  for (const facilityId of facilityIds) {
    const board = boardStoreFor(facilityId);
    if (!board) continue;
    for (const strip of board.getAll()) if (strip.state === 'DROPPED') ids.push(strip.stripId);
  }
  return ids;
}

module.exports = { gatherPlanInputs, droppedStripIds };
