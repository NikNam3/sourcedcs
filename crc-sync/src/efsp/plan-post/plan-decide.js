'use strict';

// What filed plans do to the Boards (DES-V26 §3.2-3.3): from the SOT's `flight-plans.dd1801` answer and the posted
// Strips, the actions plan-poster.js applies through the Board's plan system methods (board/plan-system.js). Pure:
// both clocks' now are parameters, nothing is read or written.
//
// Per posted Strip (a planRef whose stripId is the Strip's, any state, DROPPED included):
//   - only on a fresh answer (OK, not old): the plan amended -> `amend` while PROPOSED/PENDING_CLEARANCE and not pinned,
//     else a CHANGED `note` until DEPARTED; the plan gone -> `cancel` while PROPOSED/PENDING_CLEARANCE, else a CANCELLED
//     `note` until DEPARTED.
//   - on any answer (purge and reshift need no SOT): `purge` a PROPOSED/PENDING_CLEARANCE Strip `purgeMin` past
//     max(P-time, EDCT) in wall time, unless a controller edited it in the last 5 min; `reshift` an unpinned Strip
//     before DEPARTED and takeoff whose mission-time P-time is off by RESHIFT_MS or more (never on the WALL clock).
//   - a fresh answer whose plan now departs from a field another Facility receives (an amended depAerodrome), while
//     PROPOSED/PENDING_CLEARANCE and not pinned -> `cancel` here, and the plan posts at the new Facility. A re-route to
//     a pickup field (or to no receiver) moves nothing until pickups exist (§4): the Strip stays and is amended.
// Per plan, only on a fresh answer: `post` an I/Y/Z plan never posted at its Facility (no planRef with its id there,
// any state) and with no live Strip that stays anywhere, routed to a Facility's own field (not a pickup, which is §4),
// from `leadMin` before its real P-time until `purgeMin` after it, unless a live Strip at that Facility has its callsign
// (a hand-made one, another plan's under the plan's or its own callsign, or one posted earlier in this decision).

const { realDepartureMs, toMissionMs, toRealMs, RESHIFT_MS } = require('./plan-time');
const { planChanges } = require('./plan-fields');
const { PLAN_OWNED_STATES } = require('../plan-ref');
const { DEPARTURE_STATES } = require('../authority/strip-types/departure');

const MIN = 60000;
/** A purge waits this long after a controller's last edit of the Strip. */
const EDIT_GRACE_MS = 5 * MIN;
const POSTED_RULES = Object.freeze(['I', 'Y', 'Z']);
const BEFORE_DEPARTURE = Object.freeze(DEPARTURE_STATES.slice(0, DEPARTURE_STATES.indexOf('DEPARTED')));
const WALL = 'WALL';

/** A callsign as the one-Strip-per-callsign rule compares it: upper case, no spaces. */
function normaliseCallsign(callsign) {
  return String(callsign == null ? '' : callsign).replace(/\s+/g, '').toUpperCase();
}

const setOf = (map, key) => {
  if (!map.has(key)) map.set(key, new Set());
  return map.get(key);
};

const fresh = (answer) => !!answer && answer.state === 'OK' && !answer.old && Array.isArray(answer.value);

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
  return (entry.planNote ?? null) === 'CHANGED' ? [] : [{ kind: 'note', stripId, note: 'CHANGED' }];
}

/** The plan is gone from a fresh answer. */
function cancelOrNote(entry) {
  const { stripId, state } = entry;
  if (PLAN_OWNED_STATES.includes(state)) return [{ kind: 'cancel', stripId }];
  if (!BEFORE_DEPARTURE.includes(state) || (entry.planNote ?? null) === 'CANCELLED') return [];
  return [{ kind: 'note', stripId, note: 'CANCELLED' }];
}

/** Whether a ground-state Strip is past its purge time. `realDepMs`: the P-time in wall ms, or null. */
function purgeDue(entry, realDepMs, wallNow, missionNow) {
  if (!PLAN_OWNED_STATES.includes(entry.state) || !Number.isFinite(entry.purgeMin)) return false;
  const edited = entry.lastControllerEditWall ?? entry.planRef.lastEditWall;
  if (Number.isFinite(edited) && wallNow - edited < EDIT_GRACE_MS) return false;
  const times = [realDepMs];
  if (Number.isFinite(entry.edctUtc)) times.push(toRealMs(entry.edctUtc, wallNow, missionNow));
  const valid = times.filter(Number.isFinite);
  return valid.length > 0 && wallNow >= Math.max(...valid) + entry.purgeMin * MIN;
}

/**
 * Whether the plan now posts at another Facility: its own Strip is still the plan's (PROPOSED/PENDING_CLEARANCE, not
 * pinned) and its field routes, not as a pickup, to a different Facility. A pickup route (§4, not built) or none keeps
 * the Strip where it is. The Position is not compared: a PENDING_CLEARANCE Strip is CD's, not the receiving OPS's.
 */
function reroutes(entry, plan, routeField) {
  if (!PLAN_OWNED_STATES.includes(entry.state) || entry.planRef.pinned) return false;
  const route = routeField(plan.depAerodrome);
  return !!route && !route.pickup && route.facilityId !== entry.facilityId;
}

/** The actions for one posted Strip. `plan`: its plan in a fresh answer, null when gone, undefined when unknown. */
function decidePosted(entry, plan, { wallNow, missionNow, clockSource, routeField }) {
  if (entry.state === 'DROPPED') return [];
  if (plan && reroutes(entry, plan, routeField)) return [{ kind: 'cancel', stripId: entry.stripId }];
  const { planRef } = entry;
  const planDep = plan ? realDepartureMs(plan) : null;
  if (plan === null) {
    const cancel = cancelOrNote(entry);
    if (cancel.length && cancel[0].kind === 'cancel') return cancel;
    return [...cancel, ...timeActions(entry, planRef.realDepUtc, { wallNow, missionNow, clockSource })];
  }
  const actions = plan ? amendOrNote(entry, plan, planDep) : [];
  // An amend carries the plan's new P-time: the purge and the reshift read it at once.
  const amend = actions.find((a) => a.kind === 'amend');
  const realDep = amend ? amend.planRef.realDepUtc : planRef.realDepUtc;
  return [...actions, ...timeActions(entry, realDep, { wallNow, missionNow, clockSource })];
}

/** Purge and reshift: they need no SOT answer. `realDep`: the plan's P-time in wall ms (planRef's, or an amend's). */
function timeActions(entry, realDep, { wallNow, missionNow, clockSource }) {
  const { stripId, planRef } = entry;
  // A pinned plan's P-time is the Strip's as shown (the controller may have moved it), not the plan's.
  const shownReal = Number.isFinite(entry.missionDepUtc) ? toRealMs(entry.missionDepUtc, wallNow, missionNow) : null;
  const purgeFrom = !planRef.pinned && Number.isFinite(realDep) ? realDep : shownReal;
  if (purgeDue(entry, purgeFrom, wallNow, missionNow)) return [{ kind: 'purge', stripId }];
  if (clockSource === WALL || planRef.pinned || entry.takeoffStampedUtc != null) return [];
  if (!BEFORE_DEPARTURE.includes(entry.state) || !Number.isFinite(realDep)) return [];
  const missionDepMs = toMissionMs(realDep, wallNow, missionNow);
  if (Number.isFinite(entry.missionDepUtc) && Math.abs(missionDepMs - entry.missionDepUtc) < RESHIFT_MS) return [];
  return [{ kind: 'reshift', stripId, missionDepMs }];
}

/**
 * A `post` for a plan, or null. `postedIds`: Map<facilityId, Set<planId>> of the plans posted there (any state);
 * `livePlanIds`: plans with a live Strip that stays (anywhere: a pinned or cleared Strip keeps its plan);
 * `livePosted`: Map<facilityId, Set<callsign>> of live posted Strips, to which a post adds its own callsign.
 */
function postFor(plan, { postedIds, livePlanIds, livePosted, handMade, routeField, wallNow, missionNow }) {
  if (plan.id == null || livePlanIds.has(plan.id) || !POSTED_RULES.includes(plan.flightRules)) return null;
  const route = routeField(plan.depAerodrome);
  if (!route || route.pickup) return null;
  if (setOf(postedIds, route.facilityId).has(plan.id)) return null;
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
 * @param {object} d
 * @param {{state: string, value?: object[], old?: boolean}|null} d.answer the `flight-plans.dd1801` answer
 * @param {Array<{stripId: string, state: string, flightDataId: string, facilityId: string, purgeMin: number,
 *   planRef: object, missionDepUtc: number|null, edctUtc: number|null, lastControllerEditWall: number|null,
 *   planNote: string|null, fields: Object<string, *>, provenance: Object<string, string>,
 *   takeoffStampedUtc?: number|null}>} d.posted
 *   every DEPARTURE Strip carrying its own planRef on the receiving Boards, any state; `fields` are its flight data's
 *   values at the plan's paths (plan-fields.js), `purgeMin` its Facility's; a stamped takeoff reshifts nothing
 * @param {Map<string, Set<string>>} d.handMade normalised callsigns of live DEPARTURE Strips without a planRef, per Facility
 * @param {(field: string) => object|null} d.routeField plan-routing.js's
 * @param {number} d.wallNow
 * @param {number} d.missionNow
 * @param {string} d.clockSource the mission clock's source; 'WALL' reshifts nothing
 * @returns {object[]} actions: post, amend, note, cancel, purge, reshift (`kind`)
 */
function decidePlanActions({ answer, posted, handMade, routeField, wallNow, missionNow, clockSource }) {
  const isFresh = fresh(answer);
  const plans = isFresh ? answer.value.filter((p) => p && typeof p === 'object') : [];
  const byId = new Map(plans.map((p) => [p.id, p]));
  const clocks = { wallNow, missionNow, clockSource, routeField };
  const actions = [];
  const postedIds = new Map();
  const livePlanIds = new Set();
  const livePosted = new Map();
  for (const entry of posted || []) {
    if (!entry || !entry.planRef) continue;
    setOf(postedIds, entry.facilityId).add(entry.planRef.planId);
    const plan = !isFresh ? undefined : byId.has(entry.planRef.planId) ? byId.get(entry.planRef.planId) : null;
    const own = decidePosted(entry, plan, clocks);
    actions.push(...own);
    const leaving = plan && own.some((a) => a.kind === 'cancel');
    if (entry.state !== 'DROPPED' && !leaving) {
      livePlanIds.add(entry.planRef.planId);
      // The plan's callsign and the Strip's own (a controller may have renamed a pinned one) are both taken here.
      const live = setOf(livePosted, entry.facilityId);
      for (const c of [entry.planRef.aircraftId, entry.fields && entry.fields['identity.callsign']]) {
        const callsign = normaliseCallsign(c);
        if (callsign) live.add(callsign);
      }
    }
  }
  for (const plan of plans) {
    const post = postFor(plan, { postedIds, livePlanIds, livePosted, handMade, routeField, wallNow, missionNow });
    if (post) actions.push(post);
  }
  return actions;
}

module.exports = { decidePlanActions, normaliseCallsign, EDIT_GRACE_MS };
