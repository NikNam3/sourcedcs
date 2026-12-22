'use strict';

// Receivers between Facilities (STATE-MODEL-PLAN-S2 Task 7, ruling S2; docs/wip/DES-STATE-MODEL.md §6.4 "the receiver
// is the owner of the next airspace along the route"; 2-1-15 c; questions.md Q30). Pure: the caller (Task 8's lookups)
// passes the track view, the areas reader and the two halves of the facility directory.
//
// The flight is projected along its track course in 1 NM steps, from where it is (step 0) up to 60 NM (`local`). The
// first step point held by an area of another Facility (an area of the sender's own Facility is skipped, whoever of
// it owns it: Q30) names the candidates: that area's owners, those of every other foreign area holding the same point
// too (never a first match, DES §2), each only when its Facility's file gives it an `inbound` half (Q30: no default
// `controlAt`; none → no receiver, and nobody further on is asked). The sender needs an `outbound` half, else no
// route. No track, no course, or no area within 60 NM: no route ("no receiver", S2).
//
// Each route: `{ from, to, flow, frequency, released, controlAt }` — `frequency` and `released` from the sender's
// `outbound` half, `controlAt` from the receiver's `inbound` half (2-1-15 c; S2). `flow` is `inbound` when the flight's
// `destinationField` (clearance limit, else plan destination; null when unknown) is one of the receiving Facility's
// fields (`fieldsOfFacility`), else `outbound` (DES §6.4: "along the route (outbound) or around the destination
// (inbound)"; supervisor ruling on the Task 7 report, concern 2).
//
// The search itself (`nextOwners`) takes the points: the course here, the route for the automatic Center
// (src/automation/way-ahead.js).

const { projectPos } = require('../geo.js');

/** How far ahead the flight is projected, and the step (S2, `local`). */
const PROJECT_NM = 60;
const STEP_NM = 1;
const NM_M = 1852;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** The point `nm` along the great circle from `{ lat, lon }` on true course `courseDeg`. */
function along({ lat, lon }, courseDeg, nm) {
  const [lat2, lon2] = projectPos(lat, lon, courseDeg, nm * NM_M);
  return { lat: lat2, lon: lon2 };
}

/** The points ahead of `track` on its course, one at a time (see the head). */
function* courseAhead(track) {
  for (let nm = 0; nm <= PROJECT_NM; nm += STEP_NM) yield { ...along(track, track.courseDeg, nm), altFt: track.altFt };
}

/**
 * The owners of the first foreign area `points` meet, `{ to, facilityId }` (reader's order, each once), or [].
 * @param {Iterable<{ lat, lon, altFt }>} points in the order they are flown; none is asked for past the first foreign area
 * @param {string} fromFacility @param {{ areaAt }} areas
 */
function nextOwners(points, fromFacility, areas) {
  for (const point of points) {
    const foreign = (areas.areaAt(point) ?? []).filter(a => a.facilityId !== fromFacility);
    if (!foreign.length) continue;
    const seen = new Map();
    for (const a of foreign) for (const to of a.ownerPositionIds) if (!seen.has(to)) seen.set(to, a.facilityId);
    return [...seen].map(([to, facilityId]) => ({ to, facilityId }));
  }
  return [];
}

/**
 * The routes from `from` to the owners of the next airspace of another Facility (S2).
 * @param {{ from: string, fromFacility: string, track: { lat, lon, altFt, courseDeg }|null,
 *   areas: { areaAt(point: { lat, lon, altFt }): Array<{ facilityId: string, ownerPositionIds: string[] }> },
 *   outboundOf(pos): { released: boolean, frequency: string }|null, inboundOf(pos): { controlAt }|null,
 *   destinationField: string|null, fieldsOfFacility(facilityId): string[] }} q
 * @returns {Array<{ from, to, flow: 'outbound'|'inbound', frequency, released, controlAt }>}
 */
function crossFacilityRoutes({ from, fromFacility, track, areas, outboundOf, inboundOf, destinationField = null, fieldsOfFacility }) {
  const out = outboundOf(from);
  if (!out || !track || ![track.lat, track.lon, track.courseDeg].every(finite)) return [];
  const flowTo = (facilityId) => (destinationField !== null && fieldsOfFacility(facilityId).includes(destinationField) ? 'inbound' : 'outbound');
  return nextOwners(courseAhead(track), fromFacility, areas).flatMap(({ to, facilityId }) => {
    const inbound = inboundOf(to);
    return inbound ? [{ from, to, flow: flowTo(facilityId), frequency: out.frequency, released: out.released,
      controlAt: structuredClone(inbound.controlAt) }] : [];
  });
}

module.exports = { PROJECT_NM, STEP_NM, nextOwners, crossFacilityRoutes };
