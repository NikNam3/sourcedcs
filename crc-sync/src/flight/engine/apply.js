'use strict';

// The engine: the one place the facts, requests, relations, authority and effects are composed (docs/wip/
// DES-STATE-MODEL.md §5.1, §5.3, §5.4, §7, §11; STATE-MODEL-PLAN-S1 Task 14; H205, H211, H214; questions.md Q2, Q12,
// Q26, Q28, Q29; carry.md M1, M2). Pure: apply(world, input, ctx) answers a new world and one history item, or a
// refusal and nothing else (the world it was given is never changed; ids may have been drawn from ctx.nextId).
//   1  an answer (`answer`, `requestId`): may() checks the hat, answer.js answers the request; a grant's Input goes on
//      from step 5 with source 'grant'
//   2  the subject: missing UNKNOWN_SUBJECT, ENDED SUBJECT_ENDED, any source; only the input's own subject (M1)
//   3  the fact or relation module and the kind (step.js target): UNKNOWN_FACT, UNKNOWN_KIND
//   4  a controller's entry: PILOT_UNABLE when a simulated pilot cannot do it (pilot-word.js; for a relation after 5, when
//      its flights are known); STALE_FACT unless based on the version it changes (a relation it creates has none); an
//      entry matching an open request to the hat is that request's grant, or its stand-by for HOLD n (Q12 a, b; before
//      may: Q26); may (authority.js);
//      checkRunway (effects/runway-checks.js)
//   5  the transition (step.js runStep), version + 1
//   6  its effects (derive.js), the depth guard, the opened requests, self-coordination
//   7  triggers, 8  voids (settle.js)
//   9  the item: { id: ctx.nextId('h'), at: ctx.now, source, hat, cause, changes }, every change whole before/after
// The cause names the subject and the entry: `{ subjectId, fact | relation, kind }`, or for an answer
// `{ subjectId, answer, request, fact | relation, kind }` (the request's transition).
// A `create` input (create.js) makes a record and an `end` input (end.js) ends one (STATE-MODEL-PLAN-S2 Task 2): each
// replaces steps 1-6 with its own and goes on from step 7; causes `{ subjectId, kind: 'create' }` and
// `{ subjectId, kind: 'end', reason }` (questions.md Q12).
// `shipAircraft` and `link` make and tie a ship aircraft in the same way (ship-aircraft/change.js; ADR 0220), an `end` that names
// one is ship-aircraft/end.js's; `rename` gives its flight another callsign (ship-aircraft/rename.js).
// recheck(world, subjectIds, ctx) is steps 7-9 alone, for a track or clock change with no entry (Q29).
// The last argument `deps` replaces `effectsOf` (the tests' throwaway rows).

const { effectsOf: shippedEffects } = require('../effects/index.js');
const { checkRunway } = require('../effects/runway-checks.js');
const { may } = require('../authority.js');
const { refuse, isRefusal } = require('../refusal.js');
const { tankerOfFlight } = require('../ship/tankers.js');
const { factRefusal, relationRefusal } = require('../pilot-word.js');
const { draftOf, changesOf, recordOf } = require('./world.js');
const { subjectOf, target, runStep, ctxFor } = require('./step.js');
const { follow } = require('./derive.js');
const { matchingRequest, answerStep } = require('./answer.js');
const { settle } = require('./settle.js');
const { answerFor } = require('../requests.js');
const { viaCreate } = require('./create.js');
const { viaEnd } = require('./end.js');
const shipAircraft = require('../ship-aircraft/change.js');
const { rename } = require('../ship-aircraft/rename.js');
const { endShipAircraft } = require('../ship-aircraft/end.js');

/** STALE_FACT unless the entry was based on the version it changes (DES §5.1); creating a relation is based on none. */
function staleness(input, tgt) {
  const current = tgt.type === 'fact' ? tgt.fact.version : tgt.relation?.version;
  if (current === undefined || input.basedOnVersion === current) return null;
  const what = tgt.type === 'fact' ? tgt.mod.name : `${tgt.mod.kind} ${tgt.relation.id}`;
  return refuse('STALE_FACT', { detail: `${what} is at version ${current}, the entry was based on ${input.basedOnVersion}` });
}

/** Steps 1, 5, 6 for an answer. */
function viaAnswer(world, input, env) {
  const bad = may(input, null, world, env.ctx);
  if (bad) return bad;
  const out = answerStep(draftOf(world), input, env);
  if (isRefusal(out)) return out;
  const req = out.request;
  const what = req.relation ? { relation: req.relation.kind } : { fact: req.fact };
  return { draft: out.draft, subjectId: req.subjectId,
    cause: { subjectId: req.subjectId, answer: input.answer, request: req.id, ...what, kind: req.transition.kind } };
}

/** Steps 2-6 for a fact or relation input. */
function viaEntry(world, input, env) {
  const subject = subjectOf(world, input.subjectId);
  if (isRefusal(subject)) return subject;
  const tgt = target(world, input, subject);
  if (isRefusal(tgt)) return tgt;
  if (input.source === 'controller') {
    const unable = tgt.type === 'fact' ? factRefusal(tgt.mod, input.kind, input.args ?? {}, subject, { lookups: env.ctx.lookups, isTanker: tankerOfFlight(world, subject.id) !== null }) : null;
    if (unable) return unable;
    const stale = staleness(input, tgt);
    if (stale) return stale;
    const match = matchingRequest(world, input);
    if (isRefusal(match)) return match;
    if (match) {
      return viaAnswer(world, { source: 'controller', hat: input.hat, sessionHats: input.sessionHats,
        answer: answerFor(match, input.kind), requestId: match.id, args: input.args ?? {} }, env);
    }
    const no = may(input, subject, world, env.ctx) ?? checkRunway(input, world, ctxFor(env.ctx, world, input));
    if (no) return no;
  }
  const start = draftOf(world);
  const done = runStep(start, input, tgt, env.ctx);
  if (isRefusal(done)) return done;
  if (input.source === 'controller' && tgt.type === 'relation') {
    const unable = relationRefusal(tgt.mod, input.kind, input.args ?? {}, done.change.to.parties, world, env.ctx.lookups);
    if (unable) return unable;
  }
  const draft = follow(start, done, env, 0);
  if (isRefusal(draft)) return draft;
  const what = input.relation !== undefined ? { relation: input.relation } : { fact: input.fact };
  return { draft, subjectId: input.subjectId, cause: { subjectId: input.subjectId, ...what, kind: input.kind } };
}

const envOf = (ctx, top, deps) => ({ ctx, top, effectsOf: deps.effectsOf ?? shippedEffects });

/** Steps 1-6 by the kind of input. */
function route(world, input, env) {
  if (input.answer !== undefined) return viaAnswer(world, input, env);
  if (input.create !== undefined) return viaCreate(world, input, env);
  if (input.end !== undefined) {
    const subject = recordOf(world, input.end?.subjectId);
    return subject?.kind === 'shipAircraft' && subject.life.state === 'ACTIVE' ? endShipAircraft(world, subject, input, env) : viaEnd(world, input, env);
  }
  if (input.shipAircraft !== undefined) return shipAircraft.make(world, input, env);
  if (input.link !== undefined) return shipAircraft.relink(world, input, env);
  if (input.rename !== undefined) return rename(world, input, env);
  return viaEntry(world, input, env);
}

/**
 * Apply one input (see the head of this file).
 * @param {object} world
 * @param {object} input an Input, a CreateInput or an EndInput (shared shapes)
 * @param {{ now: number, nextId: (prefix: string) => string, lookups: object }} ctx
 * @param {{ effectsOf?: Function }} [deps]
 * @returns {{ world, item } | { refusal }}
 */
function apply(world, input, ctx, deps = {}) {
  const env = envOf(ctx, input, deps);
  const out = route(world, input, env);
  if (isRefusal(out)) return out;
  const settled = settle(out.draft, env, [out.subjectId]);
  if (isRefusal(settled)) return settled;
  const hat = input.source === 'controller' ? input.hat : null;
  return { world: settled.world,
    item: { id: ctx.nextId('h'), at: ctx.now, source: input.source, hat, cause: out.cause, changes: changesOf(settled) } };
}

/**
 * Steps 7-9 alone (Q29): after a track update or a clock step, re-check the triggers of `subjectIds` (and void what
 * that moves). Stage 2's 1 Hz clock and the scenario runner call it.
 * @returns {{ world, item } | null | { refusal }} null when nothing changed; the item's source is 'world', its cause
 *          `{ kind: 'trigger' }`
 */
function recheck(world, subjectIds, ctx, deps = {}) {
  const env = envOf(ctx, { source: 'world' }, deps);
  const settled = settle(draftOf(world), env, subjectIds);
  if (isRefusal(settled)) return settled;
  const changes = changesOf(settled);
  if (changes.length === 0) return null;
  return { world: settled.world,
    item: { id: ctx.nextId('h'), at: ctx.now, source: 'world', hat: null, cause: { kind: 'trigger' }, changes } };
}

module.exports = { apply, recheck };
