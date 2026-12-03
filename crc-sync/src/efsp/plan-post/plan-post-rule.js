'use strict';

// Whether a filed plan posts (DES-V26 §3.2), for plan-decide.js: an I/Y/Z plan never posted, routed to a Facility's own
// field (not a pickup, §4), inside its window (`leadMin` before its real P-time until `purgeMin` after it), its callsign
// free at that Facility: no live Strip has it, and no hand-made DEPARTURE with it made there after the plan was filed
// was dropped (ruling I6: the flight was worked by hand). A plan that would post but is past its window is `hasPassed`,
// which the poster logs once. Pure.

const { realDepartureMs, toMissionMs } = require('./plan-time');

const MIN = 60000;
const POSTED_RULES = Object.freeze(['I', 'Y', 'Z']);

/** A callsign as the one-Strip-per-callsign rule compares it: upper case, no spaces. */
function normaliseCallsign(callsign) {
  return String(callsign == null ? '' : callsign).replace(/\s+/g, '').toUpperCase();
}

const setOf = (map, key) => {
  if (!map.has(key)) map.set(key, new Set());
  return map.get(key);
};

/**
 * A `post` for a plan, or null. `postedIds`: Map<planId, Set<stripId>> of the plans' posted Strips (any state and
 * Facility, a re-route's drop left out); `leaving`: the stripId a re-route is judging the post without.
 * `livePosted`: Map<facilityId, Set<callsign>> of live posted Strips, to which a post adds its own callsign.
 */
function postFor(plan, { postedIds, livePosted, handMade, handMadeDropped, routeField, wallNow, missionNow }, leaving = null) {
  if (plan.id == null || !POSTED_RULES.includes(plan.flightRules)) return null;
  const strips = postedIds.get(plan.id);
  if (strips && [...strips].some((id) => id !== leaving)) return null;
  const route = routeField(plan.depAerodrome);
  if (!route || route.pickup) return null;
  const realDepMs = realDepartureMs(plan);
  if (realDepMs === null) return null;
  if (wallNow < realDepMs - route.leadMin * MIN || wallNow >= realDepMs + route.purgeMin * MIN) return null;
  const callsign = normaliseCallsign(plan.aircraftId);
  if (!callsign || consumedByHand(plan, route.facilityId, { handMadeDropped })) return null;
  for (const taken of [handMade && handMade.get(route.facilityId), livePosted.get(route.facilityId)]) {
    if (taken && taken.has(callsign)) return null;
  }
  setOf(livePosted, route.facilityId).add(callsign); // a second plan with this callsign waits
  return { kind: 'post', plan, route, realDepMs, missionDepMs: toMissionMs(realDepMs, wallNow, missionNow) };
}

/**
 * Whether a hand-made DEPARTURE Strip with the plan's callsign, made at the Facility after the plan was filed (or last
 * amended), was dropped there: the flight was worked by hand (it may have left), so the plan is consumed and never
 * posts there. `handMadeDropped`: per Facility, callsign -> the latest such Strip's creation in wall ms (plan-inputs.js).
 */
function consumedByHand(plan, facilityId, { handMadeDropped }) {
  const made = handMadeDropped && handMadeDropped.get(facilityId);
  const createdWall = made ? made.get(normaliseCallsign(plan.aircraftId)) : undefined;
  const filedAt = Date.parse(plan.amendedAt || plan.submittedAt);
  return Number.isFinite(createdWall) && Number.isFinite(filedAt) && createdWall >= filedAt;
}

/**
 * Whether a plan that would post (I/Y/Z, never posted, routed to a Facility's own field) is already past its purge time:
 * it never posts, and the poster says so once (DES-V26 §3.2; the web form warns before such a plan is filed).
 */
function hasPassed(plan, { postedIds, routeField, wallNow, handMadeDropped }) {
  if (plan.id == null || !POSTED_RULES.includes(plan.flightRules) || postedIds.has(plan.id)) return false;
  const route = routeField(plan.depAerodrome);
  if (route && consumedByHand(plan, route.facilityId, { handMadeDropped })) return false;
  const realDepMs = route && !route.pickup ? realDepartureMs(plan) : null;
  return realDepMs !== null && wallNow >= realDepMs + route.purgeMin * MIN;
}

module.exports = { postFor, hasPassed, consumedByHand, normaliseCallsign, setOf, POSTED_RULES };
