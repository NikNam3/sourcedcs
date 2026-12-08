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
//   consumption(...)  ADR 0175 ruling I6: a hand-made flight on the ground with the callsign that adopted nothing still
//                    consumes the plan routed to its Facility, so the plan does not post after the flight is dropped (it
//                    was worked by hand). Answers the plan id to link as consumed, or null.

const { ADOPTED_RULES, planIdOfPlan, planRefFor } = require('./plan-ref.js');
const { windowOf } = require('./post.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Whether no flight holds the plan's link (none, or a re-route's drop). */
const free = (planId, links) => {
  const link = links.get(planId);
  return !link || link.rerouted;
};

/** The free plans with the callsign whose departure field the Facility receives, optionally inside their window. */
function plansAt(callsign, facilityId, q, inWindow) {
  return q.cache.byCallsign(callsign).filter(p => ADOPTED_RULES.includes(p.flightRules) && free(planIdOfPlan(p), q.links)).filter(p => {
    const route = q.routing.routeField(p.depAerodrome);
    if (!route || route.facilityId !== facilityId) return false;
    if (!inWindow) return true;
    const w = windowOf(p, route);
    return w !== null && q.wallNow >= w.from && q.wallNow < w.until;
  });
}

/**
 * @param {{ hat: string, create: object }} made the making hat and the controller's create spec
 * @param {{ cache, routing, links: { get }, wallNow: number }} q
 * @returns {object} the create spec to apply (Task 12 puts it in the CreateInput)
 */
function adoptCreate({ hat, create: spec }, q) {
  if (!isPlain(spec)) return spec;
  const { planRef: _client, ...create } = spec;
  const facilityId = q.routing.facilityOf(hat);
  const plans = facilityId === null ? [] : plansAt(create.callsign, facilityId, q, true);
  return plans.length === 1 ? { ...create, planRef: planRefFor(planIdOfPlan(plans[0])) } : create;
}

/**
 * @param {object} record the flight a controller's create made, with no plan
 * @param {string} hat the making hat
 * @param {{ cache, routing, links: { get } }} q
 * @returns {string|null} the plan id the flight consumes
 */
function consumption(record, hat, q) {
  if (record.facts.surface.state === 'AIRBORNE' || record.facts.plan.state !== 'NONE') return null;
  const facilityId = q.routing.facilityOf(hat);
  if (facilityId === null) return null;
  const plans = plansAt(record.callsign, facilityId, q, false);
  return plans.length === 1 ? planIdOfPlan(plans[0]) : null;
}

module.exports = { adoptCreate, consumption };
