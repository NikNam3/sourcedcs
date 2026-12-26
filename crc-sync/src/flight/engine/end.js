'use strict';

// Ending a flight record (docs/wip/DES-STATE-MODEL.md §5.1 life; STATE-MODEL-PLAN-S2 Task 2; questions.md Q10, Q11,
// Q12, Q15, Q42). EndInput = { source: 'controller' | 'world', hat?, sessionHats?, end: { subjectId, reason } }.
//   reasons     by source (Ruling (lane B): each reason has one author, so a reason says who ended the record):
//               controller DROPPED (DES §5.1 "dropped by hand"); world PLAN_GONE (the SOT plan is gone), REROUTED (ADR
//               0175 §9: the drop after which the plan may post again), PURGED (AIM 5-1-13), NO_PARTY (DES §5.1 "no
//               Facility is a party any more", Task 10), MISSION_RESET (S6, end review R3a C1: the mission reset ends
//               every ACTIVE record before it archives the session, `local` DES §5.1, so its open plan closes), LEFT_AREA
//               (`local`: simulated traffic flew out of the airspace we work, src/traffic/fleet.js, whoever holds it); effect PARKED (row 29: landed and parked, Q42 b). JOINED stays
//               row 19's. Any other: BAD_ARGS.
//   who         a controller's end: the hat is one the session holds (UNKNOWN_POSITION) and holds control of the flight
//               (HELD, or TRANSFER_AGREED before the move: Q11, the agreement is not the receiver's yet). With control
//               NONE any Position the flight is visible to may end it (DES §5.1 "dropped by hand"; Q11 a, Task 5:
//               visibility.js seesFlight); anyone else is NOT_WRITER naming the parties, and a flight with no party at
//               all is NOBODY_HOLDS_CONTROL.
//   PURGED      only a FILED plan purges (AIM 5-1-13: a plan never activated); the plan fact moves FILED -> PURGED in
//               the same item (Q15), so the outbox sees the change. Otherwise BAD_TRANSITION.
//   the plan    every other end but PLAN_GONE and REROUTED closes an ACTIVE or AWAITING_CANCEL plan in the same item
//               (`close`; local, DES §5.1: the record ends and ATC no longer holds the plan, which AIM 5-1-15 has
//               closed or cancelled through ATC; mid review R1 I5), so the outbox sends it and the SOT plan is not
//               left `active`. A FILED plan stays FILED: the pilot may still delete it on the web.
// endDerived(world, subjectId, reason) is the end as effect rows (effects/index.js Derived), in this order: every open
// request on the flight withdrawn by its proposer (WITHDRAWN: the flight is gone, nobody answers), the plan's purge
// (PURGED) or close (an open plan, see "the plan"), every relation the flight is a party of ended by its module's onFlightEnded step (Q10), then the life
// ENDED with the reason. The engine applies them through derive.js, so a relation's own effects follow. Cause
// `{ subjectId, kind: 'end', reason }` (Q12).

const { RELATIONS } = require('../relations/index.js');
const { isOpen, compareIds } = require('../requests.js');
const { refuse, isRefusal } = require('../refusal.js');
const { hatProblem } = require('../authority.js');
const { notWriter } = require('../writer-control.js');
const { firstFlight, relationInput, input } = require('../effects/kit.js');
const { subjectOf } = require('./step.js');
const { draftOf } = require('./world.js');
const { runDerived } = require('./derive.js');
const { partiesOf, seesFlight } = require('../visibility.js');
const { endOfFlight } = require('../ship-aircraft/follow-flight.js');
const { endOne } = require('../ship-aircraft/change.js');

const REASONS = Object.freeze({
  controller: Object.freeze(['DROPPED']),
  world: Object.freeze(['PLAN_GONE', 'REROUTED', 'PURGED', 'NO_PARTY', 'MISSION_RESET', 'LEFT_AREA']),
  effect: Object.freeze(['PARKED']),
});
const ROW = 'end (DES §5.1 life)';
/** The plan ATC holds, which an end closes (mid review R1 I5). */
const OPEN_PLAN = Object.freeze(['ACTIVE', 'AWAITING_CANCEL']);
/** The ends after which the SOT plan is not ATC's to close: it is gone, or it may post again (ADR 0175 §9). */
const KEEPS_PLAN = Object.freeze(['PLAN_GONE', 'REROUTED', 'PURGED']);
const CLOSE_CITE = 'local (DES §5.1: the record ends, ATC no longer holds the plan; AIM 5-1-15)';

for (const [kind, mod] of Object.entries(RELATIONS)) {
  if (typeof mod.onFlightEnded !== 'function') throw new Error(`engine/end.js: relation ${kind} has no onFlightEnded (Q10)`);
}

const byId = (a, b) => compareIds(a.id, b.id);

/** The relations `flightId` is a flight party of, in id order. */
const relationsOf = (world, flightId) => Object.values(world.relations)
  .filter(r => r.parties.some(p => p.flightId === flightId)).sort(byId);

/** The record's plan is open with ATC and `reason` closes it (see the head). */
const closesPlan = (world, subjectId, reason) => !KEEPS_PLAN.includes(reason)
  && OPEN_PLAN.includes(world.flights[subjectId]?.facts.plan.state);

/**
 * The end of `subjectId`'s record as Derived (see the head), without row or cite (the caller's row names them).
 * @throws when a relation's onFlightEnded answers no `{ kind, args }` (a programming error)
 */
function endDerived(world, subjectId, reason) {
  const out = Object.values(world.requests).filter(r => r.subjectId === subjectId && isOpen(r)).sort(byId)
    .map(r => ({ withdraw: r.id }));
  if (reason === 'PURGED') out.push(input(subjectId, 'plan', 'purge'));
  else if (closesPlan(world, subjectId, reason)) out.push({ cite: CLOSE_CITE, ...input(subjectId, 'plan', 'close') });
  for (const rel of relationsOf(world, subjectId)) {
    const step = RELATIONS[rel.kind].onFlightEnded(rel, subjectId);
    if (step === null) continue;
    if (!step || typeof step.kind !== 'string') throw new Error(`${rel.kind}.onFlightEnded: ${JSON.stringify(step)}`);
    out.push(relationInput(firstFlight(rel), rel.kind, rel.id, step.kind, { ...(step.args ?? {}) }));
  }
  out.push(...endOfFlight(world, subjectId));
  out.push({ life: { subjectId, state: 'ENDED', reason } });
  return out;
}

/**
 * Who may end it (see the head), or null: the control holder, else any party of a flight nobody holds (Q11). The flight
 * wire's `flight-bind` asks the same (`local`: who may drop a strip may bind it).
 */
function enderProblem(world, input, flight, ctx) {
  if (input.source !== 'controller') return null;
  const hat = hatProblem(input, ctx.lookups);
  if (hat) return hat;
  const c = flight.facts.control;
  if (c.state !== 'NONE') return c.values.holder === input.hat ? null : notWriter([c.values.holder]);
  if (seesFlight(world, flight.id, input.hat, ctx)) return null;
  const parties = partiesOf(world, flight.id, ctx);
  return parties.length ? notWriter(parties) : refuse('NOBODY_HOLDS_CONTROL', { detail: flight.id });
}

/**
 * The end input's draft (see the head of this file).
 * @param {object} world
 * @param {object} input an EndInput
 * @param {{ ctx, top, effectsOf }} env the engine's env (apply.js)
 * @returns {{ draft, subjectId, cause } | Refusal}
 */
function viaEnd(world, input, env) {
  const spec = input.end;
  if (spec === null || typeof spec !== 'object') return refuse('BAD_ARGS', { detail: 'end is { subjectId, reason }' });
  const { subjectId, reason } = spec;
  const subject = subjectOf(world, subjectId);
  if (isRefusal(subject)) return subject;
  if (subject.kind === 'shipAircraft') return endOne(world, subject, input, env);
  if (subject.kind !== 'flight') return refuse('UNKNOWN_SUBJECT', { detail: `${subjectId} is not a flight` });
  const allowed = Object.hasOwn(REASONS, input.source) && input.source !== 'effect' ? REASONS[input.source] : [];
  if (!allowed.includes(reason)) return refuse('BAD_ARGS', { detail: `a ${input.source} does not end a record ${reason}` });
  const no = enderProblem(world, input, subject, env.ctx);
  if (no) return no;
  if (reason === 'PURGED' && subject.facts.plan.state !== 'FILED') {
    return refuse('BAD_TRANSITION', { detail: `PURGED with the plan ${subject.facts.plan.state} (AIM 5-1-13: never activated)` });
  }
  const derived = endDerived(world, subjectId, reason).map(d => ({ row: ROW, ...d }));
  const draft = runDerived(draftOf(world), derived, env, 0);
  if (isRefusal(draft)) return draft;
  return { draft, subjectId, cause: { subjectId, kind: 'end', reason } };
}

module.exports = { REASONS, endDerived, viaEnd, enderProblem };
