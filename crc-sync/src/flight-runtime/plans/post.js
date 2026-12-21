'use strict';

// Posting a filed plan as a flight record (ADR 0175 §1-3, §7, §9; H193; STATE-MODEL-PLAN-S2 Task 11, S3, S4;
// questions.md Q35, Q38). Ported from src/efsp/plan-post/plan-post-rule.js onto records.
//   postDecision(plan, q)  whether a plan posts now: a SOT plan with an id, status `submitted` (crc-sync's own status
//                     event re-reads the plans: an `active` plan is never posted again), `flightRules` I or Y (Z departs
//                     VFR and never posts, H193, Q38; V never), not linked yet (store.planLinks: a plan posted, adopted or
//                     consumed in this session never posts again, but after a re-route's drop, ADR 0175 §9), not a
//                     ship's (answered `ship`, which the caller logs once: FACSFAC's, deferred, ADR 0191 §6), routed
//                     (routing.js: an own field or a pickup, ADR 0191 §1-2; not yet while the field's owner is unknown),
//                     its real P-time datable
//                     (plan-time.js) and the wall clock inside the window: `leadMin` before it until `purgeMin` after it
//                     (ADR 0175 §2), and its callsign held by no live flight (§3: one flight per callsign; a CD-made one
//                     wins). A plan past its window answers `passed`, which the caller logs once.
//   post(decision, d) the world create (Task 2): callsign the plan's `aircraftId`, rules IFR (I, and Y which starts
//                     IFR), planRef `dd1801/<id>` (S4), holder the routing target (S3), or for a pickup whose target is
//                     an empty approach the one Center covering it, decided now and kept (H284, ADR 0191 §2: a later
//                     sign-on at the approach moves nothing), the plan FILED in the same item,
//                     the aircraft from the plan, and a beacon minted by the code allocator (ADR 0175 §7; IFR only, Q35).
//                     The store's code reconcile then gives the code to the new flight; a refused create gives it back.
// `leaving`: the flight a re-route or a rename is judging the post without (it ends in the same decision).

const { realDepartureMs } = require('../../efsp/plan-post/plan-time.js');
const { designatorFor, isWakeCategory } = require('../../efsp/aircraft-data.js');
const { callsignOf, callsignHolder } = require('../../flight/engine/callsigns.js');
const { POSTED_RULES, planIdOfPlan, planRefFor } = require('./plan-ref.js');

const MIN = 60000;
/** ICAO Doc 4444 item 8, type of flight: M is military. */
const MILITARY = 'M';

/** The window the plan's real P-time opens: `{ realDepMs, from, until }` in wall ms, or null when it has none. */
function windowOf(plan, route) {
  const realDepMs = realDepartureMs(plan);
  if (realDepMs === null) return null;
  return { realDepMs, from: realDepMs - route.leadMin * MIN, until: realDepMs + route.purgeMin * MIN };
}

/**
 * @param {object} plan a SOT plan record
 * @param {{ links: { get }, routing, world, wallNow: number, leaving?: string|null }} q
 * @returns {{ kind: 'post', plan, planId, route, callsign } | { kind: 'passed', planId } | { kind: 'ship', planId } | null}
 */
function postDecision(plan, q) {
  const planId = planIdOfPlan(plan);
  if (planId === null || plan.status !== 'submitted' || !POSTED_RULES.includes(plan.flightRules)) return null;
  const leaving = q.leaving ?? null;
  const link = q.links.get(planId);
  if (link && !link.rerouted && !(leaving !== null && link.flightId === leaving)) return null;
  if (q.routing.fromShip(plan)) return { kind: 'ship', planId };
  const route = q.routing.routePlan(plan);
  if (!route) return null;
  const window = windowOf(plan, route);
  if (window === null || q.wallNow < window.from) return null;
  if (q.wallNow >= window.until) return { kind: 'passed', planId };
  const callsign = callsignOf(plan.aircraftId);
  if (callsign === null || callsignHolder(q.world, callsign, leaving) !== null) return null;
  return { kind: 'post', plan, planId, route, callsign };
}

/** The record's aircraft from the plan (the DD1801 item 9 type and wake, item 10 equipment, item 8 type of flight). */
function aircraftOf(plan) {
  const wake = String(plan.wtc ?? '').trim().toUpperCase();
  return { type: designatorFor(plan.aircraftType) || null, wake: isWakeCategory(wake) ? wake : null,
    equipment: plan.equipment || null, military: plan.typeOfFlight === MILITARY };
}

/** Who holds the posted flight: the target, or the one Center covering an empty approach's pickup (H284). */
function holderFor(route, cover) {
  if (!route.pickup) return route.positionId;
  const centers = cover.coverOf(route.positionId);
  return centers.length === 1 ? centers[0] : route.positionId;
}

/**
 * @param {{ plan, planId, route, callsign }} decision a `post` of postDecision
 * @param {{ store, codes, wallClock, cover: { coverOf(pos): string[] } }} d
 * @returns {{ flightId: string } | { refusal: { refusal: string, detail?: string } }}
 */
function post(decision, { store, codes, wallClock, cover }) {
  const { plan, planId, route, callsign } = decision;
  const wallNow = wallClock.now();
  const beacon = codes.allocate(planRefFor(planId), { now: wallNow });
  const out = store.apply({ source: 'world', create: { callsign, rules: 'IFR', planRef: planRefFor(planId),
    holder: holderFor(route, cover), plan: 'FILED', aircraft: aircraftOf(plan), beacon } });
  if (out.ok) return { flightId: out.item.cause.subjectId };
  if (beacon !== null) codes.release(beacon, wallNow);
  return { refusal: { refusal: out.refusal.refusal, detail: out.refusal.detail } };
}

module.exports = { postDecision, post, windowOf, aircraftOf };
