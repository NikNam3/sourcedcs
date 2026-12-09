'use strict';

// One handler per flight-wire message type (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.7, §7). Each
// turns a checked message (messages.js) whose hat the session holds into one store call and answers its outcome,
// `{ ok: true, itemId? } | { ok: false, refusal }`. Every input is a controller's (source `controller`, the hat, the
// session's hats): no handler takes a fact kind or a source from the client.
//   flight-entry   parseEntry (grammar/index.js) over the store's world: a fact word, a relation word or an answer word
//                  (UN, SB). A given `fact` must be what the text routes to (an answer word routes to its request's fact
//                  or relation kind), else BAD_ARGS "routes to <fact>". `basedOnVersion` is required for a fact and for a
//                  relation the entry does not create (DES §5.1 versions; a creating word and an answer word are based on
//                  nothing the client holds). A trailing `CW <POS>…` comes back from the parse as `attest` and is passed
//                  on as it is (S9; questions.md Q6). `subjectId` may name a place (Q9: RQD, AUTO, CLSD, …).
//   flight-answer  the request's button: { answer, requestId, args } (DES §5.4; requests.js ANSWERS)
//   flight-undo    store.undo (S7)
//   flight-create  Q13: `airborne` required, a client's planRef stripped (messages.js); the plan link's adopt gives the
//                  create its planRef (H193, Task 11); an IFR flight gets a beacon code from the allocator (ADR 0175 §7:
//                  no new code for VFR; questions.md Q35), given back when the create is refused
//   flight-end     reason DROPPED (DES §5.1 "dropped by hand"; engine/end.js decides who may)
//   flight-bind    S5, questions.md Q37 (`local`): the writer is the control holder, else any party (end.js
//                  enderProblem, the hand drop's own rule); then the world feed binds by hand (Task 10's
//                  `feed.bindByHand`, which owns the hand bindings and Q37's conflicts: a track another flight holds by
//                  hand is BAD_ARGS "bound to <callsign>", one held by code is taken); trackId null unbinds
//   flight-view    the hat's Facility's marks (store.view; Q27's holder rule is the store's), on a flight a hat of the
//                  session in that Facility sees (session-view.js hatsSeeing: a party, not dismissed); any other id is
//                  UNKNOWN_SUBJECT, so a session neither marks nor learns of a flight it does not see (end review R3b M2)

const { parseEntry } = require('../../flight/grammar/index.js');
const { enderProblem } = require('../../flight/engine/end.js');
const { recordOf } = require('../../flight/engine/world.js');
const { refuse, isRefusal } = require('../../flight/refusal.js');
const { VIEW_MARKS } = require('./messages.js');
const { hatsSeeing } = require('./session-view.js');

const refused = (refusal) => ({ ok: false, refusal });
const outcomeOf = (out) => (out.ok ? { ok: true, itemId: out.item.id } : refused(out.refusal));
const controller = (m, hats) => ({ source: 'controller', hat: m.hat, sessionHats: hats });
const own = (table, id) => (Object.hasOwn(table, id) ? table[id] : null);

/** The ctx the grammar and the writer checks read: mission time, the Lookups over the store's world. */
function ctxOf(env, extra = {}) {
  const world = env.store.world();
  return { now: env.clock.now(), lookups: env.lookupsFor(world), world, ...extra };
}

/** What a parsed entry writes: its fact, its relation kind, or for an answer word the request's. */
function routedTo(parsed, world) {
  if (parsed.fact !== undefined) return parsed.fact;
  if (parsed.relation !== undefined) return parsed.relation;
  const req = own(world.requests, parsed.requestId);
  return req ? (req.fact ?? req.relation.kind) : null;
}

/** The engine input of a parsed entry, or a refusal. */
function inputOf(parsed, m, hats) {
  const base = controller(m, hats);
  if (parsed.answer !== undefined) return { ...base, answer: parsed.answer, requestId: parsed.requestId, args: {} };
  const based = parsed.fact !== undefined || (parsed.relationId !== undefined && parsed.relationId !== null);
  if (!based) return { ...base, subjectId: m.subjectId, ...parsed };
  if (m.basedOnVersion === undefined) return refuse('BAD_ARGS', { detail: 'basedOnVersion is required' });
  return { ...base, subjectId: m.subjectId, ...parsed, basedOnVersion: m.basedOnVersion };
}

function entry(env, m, hats) {
  const ctx = ctxOf(env, { subjectId: m.subjectId, hat: m.hat, source: 'controller' });
  if (!recordOf(ctx.world, m.subjectId)) return refused(refuse('UNKNOWN_SUBJECT', { detail: m.subjectId }));
  const parsed = parseEntry(m.text, ctx);
  if (isRefusal(parsed)) return refused(parsed);
  const routed = routedTo(parsed, ctx.world);
  if (m.fact !== undefined && m.fact !== routed) return refused(refuse('BAD_ARGS', { detail: `routes to ${routed}` }));
  const input = inputOf(parsed, m, hats);
  return isRefusal(input) ? refused(input) : outcomeOf(env.store.apply(input));
}

function answer(env, m, hats) {
  return outcomeOf(env.store.apply({ ...controller(m, hats), answer: m.answer, requestId: m.requestId, args: m.args ?? {} }));
}

function undo(env, m, hats) {
  return outcomeOf(env.store.undo(m.hat, hats, m.subjectId));
}

function create(env, m, hats) {
  const spec = { callsign: m.callsign, rules: m.rules, airborne: m.airborne, ...(m.aircraft !== undefined ? { aircraft: m.aircraft } : {}) };
  const adopted = env.planLink.adopt({ hat: m.hat, create: spec });
  const code = adopted.rules === 'IFR' ? env.codes.allocate(`create ${m.clientMutationId}`) : null;
  const out = env.store.apply({ ...controller(m, hats), create: code ? { ...adopted, beacon: code } : adopted });
  if (!out.ok && code) env.codes.release(code);
  return outcomeOf(out);
}

function end(env, m, hats) {
  return outcomeOf(env.store.apply({ ...controller(m, hats), end: { subjectId: m.subjectId, reason: 'DROPPED' } }));
}

function bind(env, m, hats) {
  const ctx = ctxOf(env);
  const fl = own(ctx.world.flights, m.subjectId);
  if (!fl) return refused(refuse('UNKNOWN_SUBJECT', { detail: m.subjectId }));
  if (fl.life.state !== 'ACTIVE') return refused(refuse('SUBJECT_ENDED', { detail: fl.id }));
  const no = enderProblem(ctx.world, controller(m, hats), fl, ctx);
  if (no) return refused(no);
  const out = env.feed.bindByHand(fl.id, m.trackId);
  return out === true ? { ok: true } : refused(out);
}

function view(env, m, hats) {
  const facilityId = env.directory.facilityOf(m.hat);
  const ctx = ctxOf(env);
  const ours = hats.filter(h => env.directory.facilityOf(h) === facilityId);
  if (hatsSeeing(ctx.world, m.subjectId, ours, env.store.views(), env.directory, ctx).length === 0) {
    return refused(refuse('UNKNOWN_SUBJECT', { detail: m.subjectId }));
  }
  const marks = Object.fromEntries(VIEW_MARKS.filter(k => Object.hasOwn(m, k)).map(k => [k, m[k]]));
  const out = env.store.view(facilityId, m.subjectId, marks);
  return isRefusal(out) ? refused(out) : { ok: true };
}

/** type -> handler(env, message, sessionHats) -> outcome. flight-resync is the wire's own (a snapshot, index.js). */
const HANDLERS = Object.freeze({
  'flight-entry': entry,
  'flight-answer': answer,
  'flight-undo': undo,
  'flight-create': create,
  'flight-end': end,
  'flight-bind': bind,
  'flight-view': view,
});

module.exports = { HANDLERS };
