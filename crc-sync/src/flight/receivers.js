'use strict';

// Receivers between Facilities (STATE-MODEL-PLAN-S2 Task 7, ruling S2; docs/wip/DES-STATE-MODEL.md §6.4 "the receiver
// is the owner of the next airspace along the route"; 2-1-15 c; questions.md Q30). Pure: the caller (Task 8's lookups)
// passes the track view, the areas reader and the two halves of the facility directory.
//
// The flight is projected along its track course in 1 NM steps, from where it is (step 0) up to 60 NM (`local`), and
// towards its cleared altitude (height-ahead.js). The first step point held by an area that is not looked past names the
// candidates: that area's owners, those of every other such area holding the same point too (never a first match, DES §2),
// each only when its Facility's file gives it an `inbound` half (Q30: no default `controlAt`; none → no receiver, and nobody
// further on is asked). The sender needs an `outbound` half, else no route. No track, no course, or no area within 60 NM: no
// route ("no receiver", S2).
//
// Looked past (`passedBy`): inside the sender's Facility, the areas of the Positions its controller works, the sender's own
// first, and those of a Position no flight is handed to by the airspace (no `inbound` half: a tower's, Q30). An own Position
// of another Facility is a receiver: an approach is no part of a combination of sectors. A flight already in the area of
// another Position of the same controller goes there and nowhere else.
//
// Each route: `{ from, to, flow, frequency, released, controlAt }` — `frequency` and `released` from the sender's
// `outbound` half, `controlAt` from the receiver's `inbound` half (2-1-15 c; S2). `flow` is `inbound` when the flight's
// `destinationField` (clearance limit, else plan destination; null when unknown) is one of the receiving Facility's
// fields (`fieldsOfFacility`), else `outbound` (DES §6.4: "along the route (outbound) or around the destination
// (inbound)"; supervisor ruling on the Task 7 report, concern 2).
//
// The search itself (`nextOwners`) takes the points: the course here, the route for the automatic Center
// (src/automation/way-ahead.js).

const { legsOver, pointsAlong } = require('./along.js');
const { heightAhead } = require('./height-ahead.js');

/** How far ahead the flight is projected, and the step (S2, `local`). */
const PROJECT_NM = 60;
const STEP_NM = 1;
/** How far a refused offer looks, to say how far it is still (`local`). */
const LOOK_NM = 2 * PROJECT_NM;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** The points ahead of `track` on its course, towards `clearedFt`, one at a time (see the head). */
function* courseAhead(track, clearedFt, reachNm) {
  const heightAt = heightAhead({ ...track, clearedFt });
  for (const { lat, lon, nm } of pointsAlong(legsOver(track, [], track.courseDeg), STEP_NM, reachNm)) yield { lat, lon, altFt: heightAt(nm), nm };
}

/**
 * @param {{ facilityId: string, hats: string[], inboundOf(pos): object|null }} sender `hats` the Positions its controller works
 * @returns {(area: { facilityId, ownerPositionIds }) => boolean} the areas looked past (see the head)
 */
const passedBy = ({ facilityId, hats, inboundOf }) => (area) => area.facilityId === facilityId
  && (area.ownerPositionIds.some(p => hats.includes(p)) || !area.ownerPositionIds.some(inboundOf));

/**
 * The owners of the first area `points` meet that is not looked past, `{ to, facilityId }` (reader's order, each once), or [].
 * @param {Iterable<{ lat, lon, altFt }>} points in the order they are flown; none is asked for past that area
 * @param {(area) => boolean} isPassed @param {{ areaAt }} areas
 */
function nextOwners(points, isPassed, areas) {
  for (const point of points) {
    const met = (areas.areaAt(point) ?? []).filter(a => !isPassed(a));
    if (!met.length) continue;
    const seen = new Map();
    for (const a of met) for (const to of a.ownerPositionIds) if (!seen.has(to)) seen.set(to, a.facilityId);
    return [...seen].map(([to, facilityId]) => ({ to, facilityId }));
  }
  return [];
}

/** The other Position of the same controller and Facility whose area the flight is in, as nextOwners answers, or []. */
function ownAt(track, from, fromFacility, hats, areas) {
  const here = (areas.areaAt({ lat: track.lat, lon: track.lon, altFt: track.altFt }) ?? []).filter(a => a.facilityId === fromFacility);
  const owners = here.flatMap(a => a.ownerPositionIds);
  return owners.includes(from) ? [] : owners.filter(p => hats.includes(p)).map(to => ({ to, facilityId: fromFacility }));
}

/**
 * Whose airspace the flight comes into next on its course, within `reachNm`: `{ owners, nm }`, the owners as nextOwners answers.
 * @param {object} q crossFacilityRoutes's
 */
function airspaceAhead({ from, fromFacility, hats = [from], track, clearedFt = null, areas, inboundOf }, reachNm) {
  const own = ownAt(track, from, fromFacility, hats, areas);
  if (own.length) return { owners: own, nm: 0 };
  let nm = 0;
  function* watched() { for (const p of courseAhead(track, clearedFt, reachNm)) { nm = p.nm; yield p; } }
  const owners = nextOwners(watched(), passedBy({ facilityId: fromFacility, hats, inboundOf }), areas);
  return { owners, nm };
}

const isOnCourse = (track) => Boolean(track) && [track.lat, track.lon, track.courseDeg].every(finite);

/**
 * Why there is no route from `from` to `to`, both of them handed flights by the airspace: `{ to: string[], nm }`, whose airspace is next
 * and how far it is. Null when that says nothing: another kind of Position, no course, none ahead, or `to`'s own within reach.
 * @param {object} q crossFacilityRoutes's @param {string} to
 */
function noRouteBecause(q, to) {
  if (!q.outboundOf(q.from) || !q.inboundOf(to) || !isOnCourse(q.track)) return null;
  const { owners, nm } = airspaceAhead(q, LOOK_NM);
  const ahead = owners.map(o => o.to);
  return ahead.length === 0 || (ahead.includes(to) && nm <= PROJECT_NM) ? null : { to: ahead, nm: Math.ceil(nm) };
}

/**
 * The routes from `from` to the owners of the next airspace (S2; see the head).
 * @param {{ from: string, fromFacility: string, hats: string[], track: { lat, lon, altFt, courseDeg, verticalFpm, groundSpeedKt }|null,
 *   clearedFt: number|null,
 *   areas: { areaAt(point: { lat, lon, altFt }): Array<{ facilityId: string, ownerPositionIds: string[] }> },
 *   outboundOf(pos): { released: boolean, frequency: string }|null, inboundOf(pos): { controlAt }|null,
 *   destinationField: string|null, fieldsOfFacility(facilityId): string[] }} q
 * @returns {Array<{ from, to, flow: 'outbound'|'inbound', frequency, released, controlAt }>}
 */
function crossFacilityRoutes(q) {
  const { from, track, outboundOf, inboundOf, destinationField = null, fieldsOfFacility } = q;
  const out = outboundOf(from);
  if (!out || !isOnCourse(track)) return [];
  const flowTo = (facilityId) => (destinationField !== null && fieldsOfFacility(facilityId).includes(destinationField) ? 'inbound' : 'outbound');
  return airspaceAhead(q, PROJECT_NM).owners.flatMap(({ to, facilityId }) => {
    const inbound = inboundOf(to);
    return inbound ? [{ from, to, flow: flowTo(facilityId), frequency: out.frequency, released: out.released,
      controlAt: structuredClone(inbound.controlAt) }] : [];
  });
}

module.exports = { PROJECT_NM, STEP_NM, passedBy, nextOwners, crossFacilityRoutes, noRouteBecause };
