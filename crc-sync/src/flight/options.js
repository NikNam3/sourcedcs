'use strict';

// Field descriptions per subject and hat (docs/wip/DES-STATE-MODEL.md §5.7, H197; STATE-MODEL-PLAN-S2 Task 6;
// questions.md Q29). What the server pushes to the generic client, so the client holds no rule: per fact of a flight
// or a place, whether the hat may write it, why not, the field's shape and the tokens that route typed text to it, and
// the open requests addressed to the hat, which ride as `shape: 'none'` cues (DES §5.4: the strip's button).
//   Description = { fact, writable, shape, range? | choices?, tokens, anyName?, reason?, version }
//   RequestCue  = { requestId, fact, kind, from, shape: 'none' }        (a relation request: `fact` is its relation kind)
//   Options     = { [fact]: Description, requests: RequestCue[] }
// writable: `may` (authority.js) lets the hat write at least one of the fact's controller kinds (a kind with a writer
//   rule other than `world`), tried in the module's declared order with `args: {}`. A kind whose writer is a field's
//   owner (movementAreaOwner, runwayOwner) is probed on the flight's own runway end first, then with `{ field }` for
//   each of the hat's fields (Q29: an airborne arrival has no end of its own, and LC lands it). An ENDED flight takes
//   no entry (the engine's SUBJECT_ENDED). A refusal the hat lifts itself (RECEIVER_APPROVAL_NEEDED: it states the
//   coordination with `CW <POS>`, S9) leaves the fact writable, its reason saying how. A fact no typed word routes to
//   (`tokensFor(fact)` empty: plan, suaStatus) is not writable for any hat, whatever its writers allow (mid review R1
//   M3): the generic client cannot write a field it has no word for (DES §5.7); its writes come from the world, the
//   SOT and the effects.
// reason: the first refusal met (first kind, first probe), as text (options-reason.js).
// shape: options-shape.js; `none` for a fact with no controller kind. tokens: tokensFor(fact), with the hat's receivers.
// anyName: a name no token of any fact claims is this fact's (a fix: there are too many to list). version: the fact's.
// Requests: every open request on the subject with `to === hat`, oldest first (requests.js oldestFor's order).
// Pure and deterministic: facts in registry order, requests by id, nothing read but the arguments.

const { FLIGHT_FACTS, PLACE_FACTS } = require('./facts/index.js');
const { may } = require('./authority.js');
const { tokensFor, takesAnyName } = require('./grammar/index.js');
const { isOpen, compareIds } = require('./requests.js');
const { recordOf } = require('./engine/world.js');
const { refuse } = require('./refusal.js');
const { shapeOf } = require('./options-shape.js');
const { reasonText } = require('./options-reason.js');

/** Writer rules naming a field's owner: probed per field (Q29). */
const FIELD_OWNERS = Object.freeze(['movementAreaOwner', 'runwayOwner']);
/** Refusals the hat lifts itself by what it types (writer-rules.js SELF_FIXABLE). */
const SELF_FIXABLE = Object.freeze(['RECEIVER_APPROVAL_NEEDED']);

const rulesOf = (writer) => (Array.isArray(writer) ? writer : [writer]);

/** The kinds a controller can meet, in the module's declared order, each with its non-world rules. */
function controllerKinds(mod) {
  return Object.keys(mod.writers)
    .map(kind => ({ kind, rules: rulesOf(mod.writers[kind]).filter(r => r.by !== 'world') }))
    .filter(k => k.rules.length > 0);
}

/** The runway end the flight is at or bound to, by its surface fact, else null. */
function ownEnd(subject) {
  const surface = subject.facts.surface;
  const end = surface && surface.values ? surface.values.runwayEnd : null;
  return typeof end === 'string' && end ? end : null;
}

/** The args each probe of a kind tries (see the head of this file). */
function probesFor(rules, subject, hat, lookups) {
  if (subject.kind !== 'flight' || !rules.some(r => FIELD_OWNERS.includes(r.by))) return [{}];
  const fields = lookups.fieldsOf(hat);
  const probes = [...(ownEnd(subject) ? [{}] : []), ...(Array.isArray(fields) ? fields : []).map(field => ({ field }))];
  return probes.length > 0 ? probes : [{}];
}

/** `{ writable, reason? }` for one fact (see the head of this file). */
function judge(name, kinds, subject, q) {
  let first = null;
  let fixable = null;
  for (const { kind, rules } of kinds) {
    for (const args of probesFor(rules, subject, q.hat, q.ctx.lookups)) {
      const input = { source: 'controller', hat: q.hat, sessionHats: q.sessionHats, subjectId: subject.id, fact: name, kind, args };
      const refusal = may(input, subject, q.world, q.ctx);
      if (refusal === null) return { writable: true };
      const seen = { refusal, rule: rules.length === 1 ? rules[0] : undefined };
      if (fixable === null && SELF_FIXABLE.includes(refusal.refusal)) fixable = seen;
      if (first === null) first = seen;
    }
  }
  if (fixable) return { writable: true, reason: reasonText(fixable.refusal, fixable.rule) };
  return { writable: false, reason: reasonText(first.refusal, first.rule) };
}

/** One fact's Description. */
function describe(name, mod, subject, q) {
  const kinds = controllerKinds(mod);
  const shape = kinds.length === 0 ? { shape: 'none' } : shapeOf(name);
  const ended = subject.kind === 'flight' && subject.life.state !== 'ACTIVE';
  const tokens = tokensFor(name, subject.kind === 'flight' ? { lookups: q.ctx.lookups, hat: q.hat } : undefined);
  let verdict;
  if (ended) verdict = { writable: false, reason: reasonText(refuse('SUBJECT_ENDED', { detail: subject.id })) };
  else if (kinds.length === 0) verdict = { writable: false, reason: 'nothing a controller writes' };
  else if (tokens.length === 0) verdict = { writable: false, reason: 'no typed word writes it' };
  else verdict = judge(name, kinds, subject, q);
  const out = { fact: name, writable: verdict.writable, ...shape, tokens, ...(takesAnyName(name) ? { anyName: true } : {}) };
  if (verdict.reason !== undefined) out.reason = verdict.reason;
  out.version = subject.facts[name].version;
  return out;
}

/** The open requests on `subjectId` addressed to `hat`, oldest first, as cues. */
function requestCues(world, subjectId, hat) {
  return Object.values(world.requests)
    .filter(r => r.subjectId === subjectId && r.to === hat && isOpen(r))
    .sort((a, b) => compareIds(a.id, b.id))
    .map(r => ({ requestId: r.id, fact: r.fact !== undefined ? r.fact : r.relation.kind, kind: r.transition.kind, from: r.from,
      shape: 'none' }));
}

/**
 * The field descriptions of `subjectId` for `hat` (see the head of this file).
 * @param {object} world
 * @param {string} subjectId a flight or a place id
 * @param {string} hat the Position the descriptions are for
 * @param {string[]} sessionHats every hat the session holds (authority step 1)
 * @param {{ lookups: object }} ctx the engine's ctx (lookups, now)
 * @returns {object|null} Options, or null when the world holds no such subject
 */
function optionsFor(world, subjectId, hat, sessionHats, ctx) {
  const subject = recordOf(world, subjectId);
  if (!subject) return null;
  const registry = subject.kind === 'place' ? PLACE_FACTS : FLIGHT_FACTS;
  const q = { world, hat, sessionHats, ctx };
  const out = {};
  for (const name of Object.keys(registry)) {
    if (Object.hasOwn(subject.facts, name)) out[name] = describe(name, registry[name], subject, q);
  }
  out.requests = requestCues(world, subjectId, hat);
  return out;
}

module.exports = { optionsFor };
