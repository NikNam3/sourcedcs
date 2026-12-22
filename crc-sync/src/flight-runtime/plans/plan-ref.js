'use strict';

// The link between a flight record and its SOT DD1801 plan (STATE-MODEL-PLAN-S2 S4, Task 11; questions.md Q38, Q39).
//   planRef      `dd1801/<SOT plan id>`, the plan fact's `values.planRef` (facts/plan.js, the one true link, Q10)
//   plan id      the SOT's positive integer id as decimal text: the key of the store's `planLinks` and of the outbox
//                entries (the SOT is sent the number)
//   rules        which `flightRules` post (I and Y, both as IFR; V never; Z never: it departs VFR, H193, Q38) and which a
//                hand-made flight adopts (I, Y and Z, H193)
//   open         the SOT statuses a by-callsign reader may see (mid review R2 M3: one open plan per callsign, ADR 0169)
// Pure.

const PREFIX = 'dd1801/';
const PLAN_ID = /^[1-9][0-9]*$/;
const POSTED_RULES = Object.freeze(['I', 'Y']);
const ADOPTED_RULES = Object.freeze(['I', 'Y', 'Z']);
const OPEN_STATUSES = Object.freeze(['submitted', 'active']);

/** The plan id of a SOT plan record, or null when it has no positive integer id. */
const planIdOfPlan = (plan) => (plan && Number.isSafeInteger(plan.id) && plan.id > 0 ? String(plan.id) : null);

/** The planRef a plan id is linked by (S4). */
const planRefFor = (planId) => `${PREFIX}${planId}`;

/** The plan id a planRef names, or null. */
function planIdOf(planRef) {
  if (typeof planRef !== 'string' || !planRef.startsWith(PREFIX)) return null;
  const id = planRef.slice(PREFIX.length);
  return PLAN_ID.test(id) ? id : null;
}

/** The plan id a flight record's plan fact links, or null. */
const flightPlanId = (flight) => planIdOf(flight?.facts?.plan?.values?.planRef ?? null);

module.exports = { PLAN_ID, POSTED_RULES, ADOPTED_RULES, OPEN_STATUSES, planIdOfPlan, planRefFor, planIdOf, flightPlanId };
