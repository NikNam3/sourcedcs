'use strict';

// One transition of the engine (docs/wip/DES-STATE-MODEL.md §5.1, §5.5; STATE-MODEL-PLAN-S1 Task 14, steps 3 and 5;
// questions.md Q2, Q23). target() finds what an input changes (step 3), runStep() runs its transition on a draft
// (step 5) and answers the change effectsOf reads:
//   { subjectId, fact | relation, kind, args, from, to, input }
// A fact's from/to are the whole Fact (version + 1); a relation's the whole Relation (from null when this input made
// it, its id then from ctx.nextId('rel')). The transition sees ctx.world (the draft's), ctx.subjectId, ctx.hat (the
// acting Position for a controller's entry, else null) and ctx.source (Q2).

const { FLIGHT_FACTS, PLACE_FACTS } = require('../facts/index.js');
const { RELATIONS } = require('../relations/index.js');
const { checkNext } = require('../fact-kit.js');
const { createRelation, stepRelation } = require('../relation-kit.js');
const { refuse, isRefusal } = require('../refusal.js');
const { recordOf, put, freshId } = require('./world.js');

/**
 * Step 3: the module and the thing an input changes.
 * @returns {{ type: 'fact', mod, fact } | { type: 'relation', mod, relation: object|null } | Refusal}
 *          UNKNOWN_FACT (no such fact or relation module, or a fact the record does not carry), UNKNOWN_KIND,
 *          UNKNOWN_SUBJECT (a relationId the world does not hold, or of another kind)
 */
function target(world, input, subject) {
  if (input.relation !== undefined) {
    const mod = typeof input.relation === 'string' && Object.hasOwn(RELATIONS, input.relation) ? RELATIONS[input.relation] : null;
    if (!mod) return refuse('UNKNOWN_FACT', { detail: `relation ${input.relation}` });
    if (input.relationId === undefined || input.relationId === null) {
      return input.kind === mod.creates ? { type: 'relation', mod, relation: null }
        : refuse('UNKNOWN_KIND', { detail: `${mod.kind} is made by ${mod.creates}, not ${input.kind}` });
    }
    const relation = Object.hasOwn(world.relations, input.relationId) ? world.relations[input.relationId] : null;
    if (!relation || relation.kind !== mod.kind) return refuse('UNKNOWN_SUBJECT', { detail: String(input.relationId) });
    if (!Object.hasOwn(mod.transitions, input.kind)) return refuse('UNKNOWN_KIND', { detail: `${mod.kind} ${input.kind}` });
    return { type: 'relation', mod, relation };
  }
  const registry = subject.kind === 'place' ? PLACE_FACTS : FLIGHT_FACTS;
  const name = input.fact;
  if (typeof name !== 'string' || !Object.hasOwn(registry, name) || !Object.hasOwn(subject.facts, name)) {
    return refuse('UNKNOWN_FACT', { detail: `${subject.kind} ${subject.id} fact ${name}` });
  }
  const mod = registry[name];
  if (!Object.hasOwn(mod.transitions, input.kind)) return refuse('UNKNOWN_KIND', { detail: `${name} ${input.kind}` });
  return { type: 'fact', mod, fact: subject.facts[name] };
}

/**
 * Step 2: the record `id` names, there and ACTIVE (DES §5.1 life). Only the input's own subject is checked (carry.md
 * M1): a relation's other flights are the creating kind's business (relations/parties.js).
 * @returns {object} the record | Refusal UNKNOWN_SUBJECT, SUBJECT_ENDED
 */
function subjectOf(world, id) {
  const subject = recordOf(world, id);
  if (!subject) return refuse('UNKNOWN_SUBJECT', { detail: String(id) });
  if (subject.kind === 'flight' && subject.life.state === 'ENDED') return refuse('SUBJECT_ENDED', { detail: id });
  return subject;
}

/** The ctx a transition, writer rule, effect or check of `input` sees (Q2). */
function ctxFor(ctx, world, input) {
  return { ...ctx, world, subjectId: input.subjectId, hat: input.source === 'controller' ? input.hat : null, source: input.source };
}

/** The current version of what a request is based on (its fact, or its relation), or null when it is gone. */
function versionOf(world, req) {
  if (req.relation) return Object.hasOwn(world.relations, req.relation.id) ? world.relations[req.relation.id].version : null;
  return recordOf(world, req.subjectId)?.facts?.[req.fact]?.version ?? null;
}

/**
 * Step 5: run the input's transition on the draft.
 * @param {object} draft
 * @param {object} input
 * @param {object} tgt target()'s answer
 * @param {object} ctx the engine's ctx (now, nextId, lookups)
 * @returns {{ draft, change } | Refusal} the transition's own refusal, as is
 * @throws when a transition answers something that is not one of its states (a programming error)
 */
function runStep(draft, input, tgt, ctx) {
  const args = input.args ?? {};
  const here = ctxFor(ctx, draft.world, input);
  if (tgt.type === 'fact') {
    const next = tgt.mod.transitions[input.kind](tgt.fact, args, here);
    if (isRefusal(next)) return next;
    const problem = checkNext(tgt.mod, next);
    if (problem) throw new Error(`${tgt.mod.name} ${input.kind}: ${problem}`);
    const to = { state: next.state, values: next.values, version: tgt.fact.version + 1 };
    const ref = { type: 'fact', subjectId: input.subjectId, fact: tgt.mod.name };
    return { draft: put(draft, ref, to),
      change: { subjectId: input.subjectId, fact: tgt.mod.name, kind: input.kind, args, from: tgt.fact, to, input } };
  }
  let to;
  if (tgt.relation === null) {
    const made = createRelation(tgt.mod, '?', input.kind, args, here);
    if (isRefusal(made)) return made;
    to = { ...made, id: freshId(ctx, 'rel', draft.world.relations) };
  } else {
    to = stepRelation(tgt.mod, tgt.relation, input.kind, args, here);
    if (isRefusal(to)) return to;
  }
  return { draft: put(draft, { type: 'relation', id: to.id }, to),
    change: { subjectId: input.subjectId, relation: tgt.mod.kind, kind: input.kind, args, from: tgt.relation, to, input } };
}

module.exports = { subjectOf, target, runStep, ctxFor, versionOf };
