'use strict';

// The one way to type on a strip (docs/superpowers/specs/2026-12-22-center-overflights-design.md §9): what a hat may do
// to the flight world, each command one store call and its outcome. The flight wire's messages (wire/handle.js), the
// automatic controller (src/automation/) and the new traffic flights (src/traffic/) all call these. Every input is a
// controller's (source `controller`, the hat, the hats of whoever types): no caller passes a fact kind or a source.
//   enter   { subjectId, text, basedOn? }   a typed line through store.enter (src/flight/line/, H290): a fact word, a
//           relation word or an answer word (UN, SB), one action or several, all or none. `basedOn` has the versions the
//           writer read; what the text writes is checked against them (DES §5.1 versions); null reads them as they are now.
//           An action another of `sessionHats` may make is made as that one. `subjectId` may name a place (Q9: HFR, CLSD,
//           …). A CHOOSE comes back with `entries`: whole lines that answer it (STATE-MODEL-PLAN-S3 Task 3). An entry that
//           went through may carry a `note` of what it did not do (wire/entry-notes.js, H212).
//           The line SAY changes nothing: the simulated pilot says its last call again (voices/repeats.js; P/CG SAY AGAIN).
//   answer  { requestId, answer, args? }    a request's answer (DES §5.4; requests.js ANSWERS)
//   undo    { subjectId }                   store.undo (S7)
//   create  { callsign, rules, airborne, aircraft?, codeOwner? }   the plan link's adopt gives it its planRef (H193); an
//           IFR flight gets a beacon code from the allocator (ADR 0175 §7: none for VFR, which gets it with FF; questions.md Q35), given
//           back when the create is refused. Answers `flightId` too. `codeOwner` names the draw in the allocator until the
//           store's reconcile names the flight
//   end     { subjectId }                   reason DROPPED (DES §5.1 "dropped by hand"; engine/end.js decides who may)
//   bind    { subjectId, trackId }          S5, questions.md Q37 (`local`): the writer is the control holder, else any
//           party (end.js enderProblem, the hand drop's own rule); then the world feed binds by hand (feed.bindByHand,
//           which owns the hand bindings and Q37's conflicts: a track another flight holds by hand is BAD_ARGS "bound to
//           <callsign>", one held by code is taken); trackId null unbinds
//   view    { subjectId, marks }            the hat's Facility's marks (store.view; Q27's holder rule is the store's), on
//           a flight a hat in that Facility sees (session-view.js hatsSeeing: a party, not dismissed); any other id is
//           UNKNOWN_SUBJECT, so nobody marks or learns of a flight they do not see (end review R3b M2)

const { dryRun } = require('../flight/suggest/index.js');
const { retype } = require('../flight/suggest/retype.js');
const { enderProblem } = require('../flight/engine/end.js');
const { recordOf } = require('../flight/engine/world.js');
const { refuse, isRefusal } = require('../flight/refusal.js');
const { hatsSeeing } = require('./wire/session-view.js');
const { noteOf } = require('./wire/entry-notes.js');

/** The one line that is no instruction. */
const SAY = 'SAY';

const refused = (refusal) => ({ ok: false, refusal });
const outcomeOf = (out) => (out.ok ? { ok: true, itemId: out.item.id } : refused(out.refusal));
const controller = ({ hat, sessionHats }) => ({ source: 'controller', hat, sessionHats });
const own = (table, id) => (Object.hasOwn(table, id) ? table[id] : null);

/**
 * @param {{ store, directory, planLink: { adopt }, codes: { allocate, release }, lookupsFor: (world) => Lookups,
 *   clock: { now() }, feed: { bindByHand } }} deps `clock` is mission time (ADR 0079)
 * @param {{ canRepeat, repeat, unable }} [deps.pilotVoices] voices/index.js's; without it nobody says anything
 * @returns {object} the commands (see the head), each `({ hat, sessionHats, … }) => { ok: true, itemId? } |
 *   { ok: false, refusal }`
 */
function createCommands({ store, directory, planLink, codes, lookupsFor, clock, feed, pilotVoices = { canRepeat: () => false, repeat: () => false, unable() {} } }) {
  /** The ctx the writer checks and a dry run read: mission time, the Lookups over the store's world. */
  function ctxNow() {
    const world = store.world();
    return { now: clock.now(), lookups: lookupsFor(world), world };
  }

  /** The line entered; a CHOOSE with its whole lines (suggest/retype.js), each one the engine would take now. */
  function enter({ hat, sessionHats, subjectId, text, basedOn = null }) {
    const ctx = ctxNow();
    if (!recordOf(ctx.world, subjectId)) return refused(refuse('UNKNOWN_SUBJECT', { detail: subjectId }));
    if (text.trim().toUpperCase() === SAY) return pilotVoices.repeat(subjectId, sessionHats) ? { ok: true } : refused(refuse('NOTHING_SAID'));
    const out = store.enter({ hat, sessionHats, subjectId, text, basedOn, anyHat: true });
    if (out.ok) { const note = noteOf(store.world(), out.item); return { ...outcomeOf(out), ...(note ? { note } : {}) }; }
    if (out.refusal.refusal === 'UNABLE_RUNWAY') pilotVoices.unable(subjectId, sessionHats, out.refusal.runwayEnd);
    if (out.refusal.refusal !== 'CHOOSE') return outcomeOf(out);
    const { before, rest, ...choose } = out.refusal;
    const whole = (t) => (before ? `${before} ${t}` : t);
    const tries = (t) => dryRun(ctx.world, subjectId, hat, sessionHats, whole(t), ctx, { anyHat: true });
    return refused({ ...choose, entries: retype(rest, choose.candidates, tries).map(whole) });
  }

  /** The word SAY as one to offer, when the pilot has something to say again to one of the hats. */
  const sayWords = (subjectId, sessionHats) => (pilotVoices.canRepeat(subjectId, sessionHats) ? [{ text: SAY, open: false, fact: 'say' }] : []);

  const answer = (c) => outcomeOf(store.apply({ ...controller(c), answer: c.answer, requestId: c.requestId, args: c.args ?? {} }));

  const undo = (c) => outcomeOf(store.undo(c.hat, c.sessionHats, c.subjectId));

  function create(c) {
    const spec = { callsign: c.callsign, rules: c.rules, airborne: c.airborne, ...(c.aircraft !== undefined ? { aircraft: c.aircraft } : {}) };
    const adopted = planLink.adopt({ hat: c.hat, create: spec });
    const code = adopted.rules === 'IFR' ? codes.allocate(c.codeOwner ?? `create ${c.callsign}`) : null;
    const out = store.apply({ ...controller(c), create: code ? { ...adopted, beacon: code } : adopted });
    if (!out.ok && code) codes.release(code);
    return out.ok ? { ...outcomeOf(out), flightId: out.item.cause.subjectId } : outcomeOf(out);
  }

  const end = (c) => outcomeOf(store.apply({ ...controller(c), end: { subjectId: c.subjectId, reason: 'DROPPED' } }));

  function bind(c) {
    const ctx = ctxNow();
    const fl = own(ctx.world.flights, c.subjectId);
    if (!fl) return refused(refuse('UNKNOWN_SUBJECT', { detail: c.subjectId }));
    if (fl.life.state !== 'ACTIVE') return refused(refuse('SUBJECT_ENDED', { detail: fl.id }));
    const no = enderProblem(ctx.world, controller(c), fl, ctx);
    if (no) return refused(no);
    const out = feed.bindByHand(fl.id, c.trackId);
    return out === true ? { ok: true } : refused(out);
  }

  function view({ hat, sessionHats, subjectId, marks }) {
    const facilityId = directory.facilityOf(hat);
    const ctx = ctxNow();
    const ours = sessionHats.filter(h => directory.facilityOf(h) === facilityId);
    if (hatsSeeing(ctx.world, subjectId, ours, store.views(), directory, ctx).length === 0) {
      return refused(refuse('UNKNOWN_SUBJECT', { detail: subjectId }));
    }
    const out = store.view(facilityId, subjectId, marks);
    return isRefusal(out) ? refused(out) : { ok: true };
  }

  return { enter, sayWords, answer, undo, create, end, bind, view };
}

module.exports = { createCommands };
