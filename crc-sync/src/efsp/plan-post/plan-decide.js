'use strict';

// What filed plans do to the Boards (DES-V26 §3.2-3.3): from the SOT's `flight-plans.dd1801` answer and the posted
// Strips, the actions plan-poster.js applies through the Board's plan system methods (board/plan-system.js). Pure:
// both clocks' now are parameters, nothing is read or written.
//
// Per posted Strip (a planRef whose stripId is the Strip's, any state, DROPPED included):
//   - only on a fresh answer (OK, not old): the plan amended -> `amend` while PROPOSED/PENDING_CLEARANCE and not pinned,
//     else a CHANGED `note` until DEPARTED; the plan gone -> `cancel` while PROPOSED/PENDING_CLEARANCE, else a CANCELLED
//     `note` until DEPARTED. A note is never raised for the plan version a controller acknowledged (planRef.acked).
//   - on any answer (purge and reshift need no SOT): `purge` a PROPOSED/PENDING_CLEARANCE Strip `purgeMin` past
//     max(P-time, EDCT) in wall time, unless a controller edited it in the last 5 min (on the WALL clock only a purge
//     keyed on planRef.realDepUtc alone, no mission time in it); `reshift` an unpinned Strip
//     before DEPARTED and takeoff whose mission-time P-time is off by RESHIFT_MS or more (never on the WALL clock).
//   - a fresh answer whose plan now departs from a field another Facility receives (an amended depAerodrome), while
//     PROPOSED/PENDING_CLEARANCE and not pinned -> `cancel` here (reason PLAN_REROUTED) and `post` there, as a pair,
//     only when that post would be accepted with this Strip gone; else the Strip stays with a CHANGED note. A re-route
//     to a pickup field (or to no receiver) moves nothing until pickups exist (§4): the Strip stays and is amended.
//     A plan-gone `cancel` carries no reason (the poster's PLAN_CANCELLED).
// Per plan, only on a fresh answer: `post` an I/Y/Z plan never posted (no planRef with its id at any Facility, in any
// state, DROPPED included, but a re-route's dropped Strip), routed to a Facility's own field (not a pickup, which is §4),
// from `leadMin` before its real P-time until `purgeMin` after it, unless a live Strip at that Facility has its callsign
// (a hand-made one, another plan's under the plan's or its own callsign, or one posted earlier in this decision).

const { realDepartureMs, toMissionMs, toRealMs, RESHIFT_MS } = require('./plan-time');
const { planChanges } = require('./plan-fields');
const { PLAN_OWNED_STATES, GONE_VERSION, sameVersion } = require('../plan-ref');
const { planVersionOf } = require('./plan-version');
const { DEPARTURE_STATES } = require('../authority/strip-types/departure');

const MIN = 60000;
/** A purge waits this long after a controller's last edit of the Strip. */
const EDIT_GRACE_MS = 5 * MIN;
const POSTED_RULES = Object.freeze(['I', 'Y', 'Z']);
const BEFORE_DEPARTURE = Object.freeze(DEPARTURE_STATES.slice(0, DEPARTURE_STATES.indexOf('DEPARTED')));
const WALL = 'WALL';
/** The retire reason of a re-route's cancel: board/plan-system.js stamps `planRef.rerouted`, so it is not "posted". */
const REROUTED = 'PLAN_REROUTED';

/** A callsign as the one-Strip-per-callsign rule compares it: upper case, no spaces. */
function normaliseCallsign(callsign) {
  return String(callsign == null ? '' : callsign).replace(/\s+/g, '').toUpperCase();
}

const setOf = (map, key) => {
  if (!map.has(key)) map.set(key, new Set());
  return map.get(key);
};

/** Whether an answer is fresh: OK, not old, with a value. Only a fresh answer posts, amends or cancels. */
const isFreshAnswer = (answer) => !!answer && answer.state === 'OK' && !answer.old && Array.isArray(answer.value);

/**
 * The amend or note for a posted Strip whose plan is in the answer, or none.
 * @returns {object[]}
 */
function amendOrNote(entry, plan, realDepMs) {
  const { stripId, state, planRef } = entry;
  if (!BEFORE_DEPARTURE.includes(state)) return [];
  const changes = planChanges(plan, entry.fields, entry.provenance);
  const timeMoved = realDepMs !== null && realDepMs !== planRef.realDepUtc;
  const callsignMoved = (plan.aircraftId ?? null) !== planRef.aircraftId;
  if (!Object.keys(changes).length && !timeMoved && !callsignMoved) return [];
  if (PLAN_OWNED_STATES.includes(state) && !planRef.pinned) {
    const ref = { planId: planRef.planId, aircraftId: plan.aircraftId ?? null, realDepUtc: realDepMs ?? planRef.realDepUtc };
    return [{ kind: 'amend', stripId, changes, planRef: ref }];
  }
  return changedNote(entry, plan);
}

/**
 * A CHANGED or CANCELLED note for the plan as it stands (`plan` null: gone), or none: none when a controller
 * acknowledged this very version (planRef.acked), or the open note was raised for it (planRef.noted; an open note with
 * no version is left alone). The applier stores the version with the note (plan-apply.js).
 */
function noteFor(entry, note, version) {
  const { planRef } = entry;
  if (sameVersion(planRef.acked, version)) return [];
  if ((entry.planNote ?? null) === note && (!planRef.noted || sameVersion(planRef.noted, version))) return [];
  return [{ kind: 'note', stripId: entry.stripId, note }];
}
const changedNote = (entry, plan) => noteFor(entry, 'CHANGED', planVersionOf(plan));

/** The plan is gone from a fresh answer. */
function cancelOrNote(entry) {
  const { stripId, state } = entry;
  if (PLAN_OWNED_STATES.includes(state)) return [{ kind: 'cancel', stripId }];
  if (!BEFORE_DEPARTURE.includes(state)) return [];
  return noteFor(entry, 'CANCELLED', GONE_VERSION);
}

/**
 * Whether a purge can be judged on the WALL clock (the mission clock lost DCS: its offset to the Strip's mission times
 * is unknown): only one keyed on `planRef.realDepUtc` alone, real UTC, with no EDCT and no controller edit of the Strip
 * (both mission times). A pinned plan's shown P-time is a mission time too.
 */
function wallPurgeable(entry) {
  return !entry.planRef.pinned && !Number.isFinite(entry.edctUtc) && !Number.isFinite(entry.lastControllerEditWall);
}

/** Whether a ground-state Strip is past its purge time. `realDepMs`: the P-time in wall ms, or null. */
function purgeDue(entry, realDepMs, wallNow, missionNow, clockSource) {
  if (!PLAN_OWNED_STATES.includes(entry.state) || !Number.isFinite(entry.purgeMin)) return false;
  if (clockSource === WALL && !wallPurgeable(entry)) return false;
  const edited = entry.lastControllerEditWall ?? entry.planRef.lastEditWall;
  if (Number.isFinite(edited) && wallNow - edited < EDIT_GRACE_MS) return false;
  const times = [realDepMs];
  if (Number.isFinite(entry.edctUtc)) times.push(toRealMs(entry.edctUtc, wallNow, missionNow));
  const valid = times.filter(Number.isFinite);
  return valid.length > 0 && wallNow >= Math.max(...valid) + entry.purgeMin * MIN;
}

/**
 * Whether the plan now departs from a field another Facility receives: its Strip is still the plan's
 * (PROPOSED/PENDING_CLEARANCE, not pinned) and the field routes, not as a pickup, to a different Facility. A pickup
 * route (§4, not built) or none keeps the Strip where it is. The Position is not compared: a PENDING_CLEARANCE Strip is
 * CD's, not the receiving OPS's.
 */
function reroutes(entry, plan, routeField) {
  if (!PLAN_OWNED_STATES.includes(entry.state) || entry.planRef.pinned) return false;
  const route = routeField(plan.depAerodrome);
  return !!route && !route.pickup && route.facilityId !== entry.facilityId;
}

/**
 * The actions for one posted Strip. `plan`: its plan in a fresh answer, null when gone, undefined when unknown.
 * `tryPost(plan, stripId)`: the post the plan would get with this Strip gone (or null), for a re-route.
 */
function decidePosted(entry, plan, { wallNow, missionNow, clockSource, routeField, tryPost }) {
  if (entry.state === 'DROPPED') return [];
  const { planRef } = entry;
  const clocks = { wallNow, missionNow, clockSource };
  if (plan === null) {
    const cancel = cancelOrNote(entry);
    if (cancel.length && cancel[0].kind === 'cancel') return cancel;
    return [...cancel, ...timeActions(entry, planRef.realDepUtc, clocks)];
  }
  if (plan && reroutes(entry, plan, routeField)) {
    // A re-route is a pair: the Strip goes only when the plan posts at its new Facility in the same decision. A post
    // that would be refused there keeps this Strip, with the CHANGED note, so the plan never ends up with no Strip.
    const post = tryPost(plan, entry.stripId);
    if (post) return [{ kind: 'cancel', stripId: entry.stripId, reason: REROUTED }, post];
    return [...changedNote(entry, plan), ...timeActions(entry, planRef.realDepUtc, clocks)];
  }
  const actions = plan ? amendOrNote(entry, plan, realDepartureMs(plan)) : [];
  // An amend carries the plan's new P-time: the purge and the reshift read it at once.
  const amend = actions.find((a) => a.kind === 'amend');
  const realDep = amend ? amend.planRef.realDepUtc : planRef.realDepUtc;
  return [...actions, ...timeActions(entry, realDep, clocks)];
}

/** Purge and reshift: they need no SOT answer. `realDep`: the plan's P-time in wall ms (planRef's, or an amend's). */
function timeActions(entry, realDep, { wallNow, missionNow, clockSource }) {
  const { stripId, planRef } = entry;
  // A pinned plan's P-time is the Strip's as shown (Block 6: the controller may have moved it), not the plan's.
  const shownReal = Number.isFinite(entry.shownDepUtc) ? toRealMs(entry.shownDepUtc, wallNow, missionNow) : null;
  const purgeFrom = !planRef.pinned && Number.isFinite(realDep) ? realDep : shownReal;
  if (purgeDue(entry, purgeFrom, wallNow, missionNow, clockSource)) return [{ kind: 'purge', stripId }];
  if (clockSource === WALL || planRef.pinned || entry.takeoffStampedUtc != null) return [];
  if (!BEFORE_DEPARTURE.includes(entry.state) || !Number.isFinite(realDep)) return [];
  const missionDepMs = toMissionMs(realDep, wallNow, missionNow);
  if (Number.isFinite(entry.missionDepUtc) && Math.abs(missionDepMs - entry.missionDepUtc) < RESHIFT_MS) return [];
  return [{ kind: 'reshift', stripId, missionDepMs }];
}

/**
 * A `post` for a plan, or null. `postedIds`: Map<planId, Set<stripId>> of the plans' posted Strips (any state and
 * Facility, a re-route's drop left out); `leaving`: the stripId a re-route is judging the post without.
 * `livePosted`: Map<facilityId, Set<callsign>> of live posted Strips, to which a post adds its own callsign.
 */
function postFor(plan, { postedIds, livePosted, handMade, routeField, wallNow, missionNow }, leaving = null) {
  if (plan.id == null || !POSTED_RULES.includes(plan.flightRules)) return null;
  const strips = postedIds.get(plan.id);
  if (strips && [...strips].some((id) => id !== leaving)) return null;
  const route = routeField(plan.depAerodrome);
  if (!route || route.pickup) return null;
  const realDepMs = realDepartureMs(plan);
  if (realDepMs === null) return null;
  if (wallNow < realDepMs - route.leadMin * MIN || wallNow >= realDepMs + route.purgeMin * MIN) return null;
  const callsign = normaliseCallsign(plan.aircraftId);
  if (!callsign) return null;
  for (const taken of [handMade && handMade.get(route.facilityId), livePosted.get(route.facilityId)]) {
    if (taken && taken.has(callsign)) return null;
  }
  setOf(livePosted, route.facilityId).add(callsign); // a second plan with this callsign waits
  return { kind: 'post', plan, route, realDepMs, missionDepMs: toMissionMs(realDepMs, wallNow, missionNow) };
}

/**
 * Whether a plan that would post (I/Y/Z, never posted, routed to a Facility's own field) is already past its purge time:
 * it never posts, and the poster says so once (DES-V26 §3.2; the web form warns before such a plan is filed).
 */
function hasPassed(plan, { postedIds, routeField, wallNow }) {
  if (plan.id == null || !POSTED_RULES.includes(plan.flightRules) || postedIds.has(plan.id)) return false;
  const route = routeField(plan.depAerodrome);
  const realDepMs = route && !route.pickup ? realDepartureMs(plan) : null;
  return realDepMs !== null && wallNow >= realDepMs + route.purgeMin * MIN;
}

/**
 * @param {object} d
 * @param {{state: string, value?: object[], old?: boolean}|null} d.answer the `flight-plans.dd1801` answer
 * @param {Array<{stripId: string, state: string, flightDataId: string, facilityId: string, purgeMin: number,
 *   planRef: object, missionDepUtc: number|null, shownDepUtc: number|null, edctUtc: number|null, lastControllerEditWall: number|null,
 *   planNote: string|null, fields: Object<string, *>, provenance: Object<string, string>,
 *   takeoffStampedUtc?: number|null}>} d.posted
 *   every DEPARTURE Strip carrying its own planRef on the receiving Boards, any state; `missionDepUtc` is the plan's
 *   P-time on the Strip (timeInputs, what a reshift moves), `shownDepUtc` Block 6's (time-chains.js); `fields` are its flight data's
 *   values at the plan's paths (plan-fields.js), `purgeMin` its Facility's; a stamped takeoff reshifts nothing
 * @param {Map<string, Set<string>>} d.handMade normalised callsigns of live DEPARTURE Strips without a planRef, per Facility
 * @param {(field: string) => object|null} d.routeField plan-routing.js's
 * @param {number} d.wallNow
 * @param {number} d.missionNow
 * @param {string} d.clockSource the mission clock's source; 'WALL' reshifts nothing
 * @returns {object[]} actions: post, amend, note, cancel, purge, reshift, skip (`kind`; a skip is a plan past its time)
 */
function decidePlanActions({ answer, posted, handMade, routeField, wallNow, missionNow, clockSource }) {
  const isFresh = isFreshAnswer(answer);
  const plans = isFresh ? answer.value.filter((p) => p && typeof p === 'object') : [];
  const byId = new Map(plans.map((p) => [p.id, p]));
  const entries = (posted || []).filter((e) => e && e.planRef);
  const index = { ...indexPosted(entries), handMade, routeField, wallNow, missionNow };
  const handled = new Set();
  const tryPost = (plan, stripId) => {
    const post = postFor(plan, index, stripId);
    if (post) handled.add(plan.id);
    return post;
  };
  const clocks = { wallNow, missionNow, clockSource, routeField, tryPost };
  const actions = [];
  for (const entry of entries) {
    const plan = !isFresh ? undefined : byId.has(entry.planRef.planId) ? byId.get(entry.planRef.planId) : null;
    actions.push(...decidePosted(entry, plan, clocks));
  }
  for (const plan of plans) {
    if (handled.has(plan.id)) continue;
    const post = postFor(plan, index);
    if (post) actions.push(post);
    else if (hasPassed(plan, index)) actions.push({ kind: 'skip', planId: plan.id, reason: 'PASSED' });
  }
  return actions;
}

/**
 * What the posted Strips take, before any decision. `postedIds`: per plan, its posted Strips in any state at any
 * Facility, DROPPED included, except a re-route's drop (`planRef.rerouted`): a purged or cancelled plan never posts
 * again, and A to B and back to A posts at A again. A reset plan does post again: at the mission reset the poster
 * unlinks its dropped Strips (`planRef.stripId` null, plan-post/plan-inputs.js), so they are no posted entries. `livePosted`: per Facility, the callsigns of its live posted
 * Strips (the plan's and the Strip's own).
 */
function indexPosted(entries) {
  const postedIds = new Map();
  const livePosted = new Map();
  for (const entry of entries) {
    if (!entry.planRef.rerouted) setOf(postedIds, entry.planRef.planId).add(entry.stripId);
    if (entry.state === 'DROPPED') continue;
    // The plan's callsign and the Strip's own (a controller may have renamed a pinned one) are both taken here.
    const live = setOf(livePosted, entry.facilityId);
    for (const c of [entry.planRef.aircraftId, entry.fields && entry.fields['identity.callsign']]) {
      const callsign = normaliseCallsign(c);
      if (callsign) live.add(callsign);
    }
  }
  return { postedIds, livePosted };
}

module.exports = { decidePlanActions, normaliseCallsign, isFreshAnswer, EDIT_GRACE_MS };
