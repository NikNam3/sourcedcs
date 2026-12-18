'use strict';

// One handler per flight-wire message type (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.7, §7). Each
// turns a checked message (messages.js) whose hat the session holds into one store call and answers its outcome,
// `{ ok: true, itemId? } | { ok: false, refusal }`. Every input is a controller's (source `controller`, the hat, the
// session's hats): no handler takes a fact kind or a source from the client.
//   flight-entry   a typed line through store.enter (src/flight/line/, H290): a fact word, a relation word or an answer word
//                  (UN, SB), one action or several, all or none. `basedOn` has the versions the controller read; what the
//                  text writes is checked against them (DES §5.1 versions). An action another hat of the session may make
//                  is made as that one. `subjectId` may name a place (Q9: HFR, X HFR, CLSD, …). A CHOOSE comes back with
//                  `entries`: whole lines that answer it (STATE-MODEL-PLAN-S3 Task 3). An entry that went through may carry a
//                  `note` of what it did not do (entry-notes.js: a frequency change with no handoff, H212).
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

const { dryRun } = require('../../flight/suggest/index.js');
const { retype } = require('../../flight/suggest/retype.js');
const { enderProblem } = require('../../flight/engine/end.js');
const { recordOf } = require('../../flight/engine/world.js');
const { refuse, isRefusal } = require('../../flight/refusal.js');
const { VIEW_MARKS } = require('./messages.js');
const { hatsSeeing } = require('./session-view.js');
const { noteOf } = require('./entry-notes.js');

const refused = (refusal) => ({ ok: false, refusal });
const outcomeOf = (out) => (out.ok ? { ok: true, itemId: out.item.id } : refused(out.refusal));
const controller = (m, hats) => ({ source: 'controller', hat: m.hat, sessionHats: hats });
const own = (table, id) => (Object.hasOwn(table, id) ? table[id] : null);

/** The ctx the writer checks and a dry run read: mission time, the Lookups over the store's world. */
function ctxOf(env) {
  const world = env.store.world();
  return { now: env.clock.now(), lookups: env.lookupsFor(world), world };
}

/** The line entered; a CHOOSE with its whole lines (suggest/retype.js), each one the engine would take now. */
function entry(env, m, hats) {
  const ctx = ctxOf(env);
  if (!recordOf(ctx.world, m.subjectId)) return refused(refuse('UNKNOWN_SUBJECT', { detail: m.subjectId }));
  const out = env.store.enter({ hat: m.hat, sessionHats: hats, subjectId: m.subjectId, text: m.text, basedOn: m.basedOn, anyHat: true });
  if (out.ok) { const note = noteOf(env.store.world(), out.item); return { ...outcomeOf(out), ...(note ? { note } : {}) }; }
  if (out.refusal.refusal !== 'CHOOSE') return outcomeOf(out);
  const { before, rest, ...choose } = out.refusal;
  const whole = (text) => (before ? `${before} ${text}` : text);
  const tries = (text) => dryRun(ctx.world, m.subjectId, m.hat, hats, whole(text), ctx, { anyHat: true });
  return refused({ ...choose, entries: retype(rest, choose.candidates, tries).map(whole) });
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
