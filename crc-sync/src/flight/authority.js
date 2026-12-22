'use strict';

// may: who may write what (docs/wip/DES-STATE-MODEL.md §5.6; H205, H212; STATE-MODEL-PLAN-S1 Task 12; questions.md
// Q22, Q23, Q26; rulings R5, M4). One pure function that holds no list of its own: it asks the fact or relation module
// for the writer rule of the kind and evaluates it (writer-rules.js). Only a controller's entry is judged; the world,
// effects and grants (whose request was answered by its addressee) are not. In order:
//   1. the hat is one the session holds and a Position (UNKNOWN_POSITION). An answer stops here: the request module
//      checks the addressee or proposer, and every answer is exempt from step 2 (Q26).
//   2. offered to you (H205): an open handoff offer of the subject's control to the hat → OFFERED_ACCEPT_FIRST naming
//      who offered it (the oldest offer, requests.js order). Fact and relation inputs alike.
//   3. the module's writer rule for the kind. A fact input on a flight reads the flight facts, on a place the place
//      facts (Q22). A relation input with a relationId reads that relation; without one, the creating kind makes the
//      relation (createRelation, pure) and the rules are evaluated over the parties it names (M4); a refusal of the
//      creation is answered as is.
// Unknown fact, relation, relation id or kind are refused here too (UNKNOWN_FACT / UNKNOWN_SUBJECT / UNKNOWN_KIND), so
// may never throws on an entry; the engine (Task 14) checks them before calling it.

const { FLIGHT_FACTS, PLACE_FACTS } = require('./facts/index.js');
const { RELATIONS } = require('./relations/index.js');
const { createRelation } = require('./relation-kit.js');
const { isOpen, compareIds } = require('./requests.js');
const { refuse, isRefusal } = require('./refusal.js');
const { evaluateAll } = require('./writer-rules.js');

/** The fact whose open requests are handoff offers (DES §5.4, H205). */
const OFFERED_FACT = 'control';

/** UNKNOWN_POSITION unless the hat is one the session holds and a Position (step 1; create.js and end.js ask it too). */
function hatProblem({ hat, sessionHats }, lookups) {
  const held = typeof hat === 'string' && hat.length > 0 && Array.isArray(sessionHats) && sessionHats.includes(hat);
  return held && lookups.isPosition(hat) ? null : refuse('UNKNOWN_POSITION', { detail: String(hat) });
}

/** The oldest open offer of `subjectId`'s control to `hat`, or null. */
function offerTo(world, subjectId, hat) {
  const offers = Object.values(world.requests)
    .filter(r => r.subjectId === subjectId && r.fact === OFFERED_FACT && r.to === hat && isOpen(r))
    .sort((a, b) => compareIds(a.id, b.id));
  return offers[0] ?? null;
}

function factTarget(input, subject) {
  const registry = subject.kind === 'place' ? PLACE_FACTS : FLIGHT_FACTS;
  if (typeof input.fact !== 'string' || !Object.hasOwn(registry, input.fact)) {
    return refuse('UNKNOWN_FACT', { detail: `${subject.kind} fact ${input.fact}` });
  }
  const mod = registry[input.fact];
  if (!Object.hasOwn(mod.writers, input.kind)) return refuse('UNKNOWN_KIND', { detail: `${input.fact} ${input.kind}` });
  return { rules: mod.writers[input.kind], relation: null, creating: false };
}

function relationTarget(input, world, ctx) {
  if (typeof input.relation !== 'string' || !Object.hasOwn(RELATIONS, input.relation)) {
    return refuse('UNKNOWN_FACT', { detail: `relation ${input.relation}` });
  }
  const mod = RELATIONS[input.relation];
  if (input.relationId === undefined || input.relationId === null) {
    const made = createRelation(mod, '?', input.kind, input.args ?? {}, ctx);
    return isRefusal(made) ? made : { rules: mod.writers[input.kind], relation: made, creating: true };
  }
  const relation = Object.hasOwn(world.relations, input.relationId) ? world.relations[input.relationId] : null;
  if (!relation || relation.kind !== mod.kind) return refuse('UNKNOWN_SUBJECT', { detail: String(input.relationId) });
  if (!Object.hasOwn(mod.writers, input.kind)) return refuse('UNKNOWN_KIND', { detail: `${mod.kind} ${input.kind}` });
  return { rules: mod.writers[input.kind], relation, creating: false };
}

/**
 * May this entry be written (see the head of this file)?
 * @param {object} input an Input (shared shapes): a fact, relation or answer input
 * @param {object|null} subject the record `input.subjectId` names (a flight, or a place for a place fact)
 * @param {object} world
 * @param {{ lookups: object }} ctx the engine's ctx; `world`, `subjectId`, `hat` and `source` are set from the input
 *        for the creating kind's dry run
 * @returns {null|object} null (may) or a refusal
 */
function may(input, subject, world, ctx) {
  if (!input || input.source !== 'controller') return null;
  const badHat = hatProblem(input, ctx.lookups);
  if (badHat) return badHat;
  if (input.answer !== undefined) return null;
  if (!subject) return refuse('UNKNOWN_SUBJECT', { detail: String(input.subjectId) });
  const offer = offerTo(world, input.subjectId, input.hat);
  if (offer) return refuse('OFFERED_ACCEPT_FIRST', { by: offer.from });
  const inner = { ...ctx, world, subjectId: input.subjectId, hat: input.hat, source: input.source };
  const target = input.relation !== undefined ? relationTarget(input, world, inner) : factTarget(input, subject);
  if (isRefusal(target)) return target;
  return evaluateAll(target.rules, { hat: input.hat, input, args: input.args ?? {}, subject, relation: target.relation,
    creating: target.creating, world, lookups: ctx.lookups });
}

module.exports = { may, hatProblem };
