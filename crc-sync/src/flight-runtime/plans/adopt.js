'use strict';

// A hand-made flight adopts the callsign's filed plan (H193; questions.md Q13, Q38; STATE-MODEL-PLAN-S2 Task 11).
//   adoptCreate({ hat, create }, q)  a controller's create spec, answered as the spec to apply: any `planRef` the client sent is dropped (Q13: set only by the
//                    server, as ADR 0175 §3 strips a client's), then the create carries `dd1801/<id>` of the one plan
//                    that: has the callsign and an open status (filed-cache.js byCallsign, mid review R2 M3), `flightRules`
//                    I, Y or Z (H193: Z adopts though it never posts), departs from a field the hat's Facility receives
//                    plans for (routing.js, a pickup field included: H193 "scoped by Facility, field and time"), with the
//                    wall clock inside its post window (post.js windowOf), and not linked to a flight yet (store.planLinks;
//                    a re-route's drop frees it: ADR 0175 §9, what counts as posted). The engine files the plan in the same item
//                    (engine/create.js). Several plans (the SOT allows one open plan per callsign, so a stale cache):
//                    none, never a first match.
//   adoptableFor(flight, hat, q)  the same plan for a flight with no plan whose IFR clearance or `IFR` `hat` enters (H193,
//                    B12; ADR 0191 §7: VFR to IFR; effect rows 11, 36): its planRef, or null. A plan this flight already
//                    consumed (I6) is its own to adopt.
//   A Facility receives a plan when the plan routes to it, or when the hat is the Center covering the empty approach the
//                    pickup routes to (approach-cover.js coverOf, H284; ADR 0191 §2).
//   consumption(...)  ADR 0175 ruling I6: a hand-made flight on the ground with the callsign that adopted nothing still
//                    consumes the plan routed to its Facility, so the plan does not post after the flight is dropped (it
//                    was worked by hand). Answers the plan id to link as consumed, or null.

const { ADOPTED_RULES, planIdOfPlan, planRefFor } = require('./plan-ref.js');
const { windowOf } = require('./post.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

const NO_COVER = Object.freeze({ coverOf: () => [] });

/** Whether no flight holds the plan's link (none, or a re-route's drop), or only `own`, which consumed it (I6). */
const free = (planId, links, own = null) => {
  const link = links.get(planId);
  return !link || link.rerouted || (own !== null && link.flightId === own);
};

/** The route reaches the hat: its Facility's, or the empty approach's it covers (see the head). */
const receives = (route, at, cover) => route.facilityId === at.facilityId || cover.coverOf(route.positionId).includes(at.hat);

/** The free plans with the callsign whose departure field the hat's Facility receives, optionally inside their window. */
function plansAt(callsign, at, q, inWindow, own = null) {
  const cover = q.cover ?? NO_COVER;
  return q.cache.byCallsign(callsign).filter(p => ADOPTED_RULES.includes(p.flightRules) && free(planIdOfPlan(p), q.links, own)).filter(p => {
    const route = q.routing.routePlan(p);
    if (!route || !receives(route, at, cover)) return false;
    if (!inWindow) return true;
    const w = windowOf(p, route);
    return w !== null && q.wallNow >= w.from && q.wallNow < w.until;
  });
}

/**
 * @param {{ hat: string, create: object }} made the making hat and the controller's create spec
 * @param {{ cache, routing, links: { get }, wallNow: number, cover? }} q
 * @returns {object} the create spec to apply (Task 12 puts it in the CreateInput)
 */
function adoptCreate({ hat, create: spec }, q) {
  if (!isPlain(spec)) return spec;
  const { planRef: _client, ...create } = spec;
  const facilityId = q.routing.facilityOf(hat);
  const plans = facilityId === null ? [] : plansAt(create.callsign, { facilityId, hat }, q, true);
  return plans.length === 1 ? { ...create, planRef: planRefFor(planIdOfPlan(plans[0])) } : create;
}

/**
 * @param {object|null} flight the flight a controller's IFR clearance or `IFR` is on
 * @param {string} hat the entering hat
 * @param {{ cache, routing, links: { get }, wallNow: number, cover? }} q
 * @returns {string|null} the planRef it adopts
 */
function adoptableFor(flight, hat, q) {
  if (!flight || flight.facts.plan.state !== 'NONE') return null;
  const facilityId = q.routing.facilityOf(hat);
  const plans = facilityId === null ? [] : plansAt(flight.callsign, { facilityId, hat }, q, true, flight.id);
  return plans.length === 1 ? planRefFor(planIdOfPlan(plans[0])) : null;
}

/**
 * @param {object} record the flight a controller's create made, with no plan
 * @param {string} hat the making hat
 * @param {{ cache, routing, links: { get }, cover? }} q
 * @returns {string|null} the plan id the flight consumes
 */
function consumption(record, hat, q) {
  if (record.facts.surface.state === 'AIRBORNE' || record.facts.plan.state !== 'NONE') return null;
  const facilityId = q.routing.facilityOf(hat);
  if (facilityId === null) return null;
  const plans = plansAt(record.callsign, { facilityId, hat }, q, false);
  return plans.length === 1 ? planIdOfPlan(plans[0]) : null;
}

module.exports = { adoptCreate, adoptableFor, consumption };
