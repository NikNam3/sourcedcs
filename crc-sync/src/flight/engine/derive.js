'use strict';

// Step 6 of the engine: what one applied change causes, applied in the same item (docs/wip/DES-STATE-MODEL.md §5.3,
// §5.4, §11; STATE-MODEL-PLAN-S1 Task 14; task-13-report.md "What Task 14 must do"; questions.md Q28). For each Derived
// of effectsOf(change, world, ctx):
//   { refuse }          alone: the whole entry is refused with it, as is
//   { replace: { open } } alone: the change is not applied (the draft goes back to before it) and the request opens
//                        instead (H214)
//   { input }           run from step 5 (no authority, no version check, no runway check), then its own effects, one
//                        level deeper; deeper than MAX_DEPTH is EFFECT_LOOP. Its refusal refuses the whole entry with
//                        `detail: 'effect <row>: <code> (…)'` (Q28)
//   { life }            the record's life changes (no effects); undo reopens it
//   { create }          one record per member (split-record.js), each a `record` change; a callsign held by another
//                        live flight refuses the entry (CALLSIGN_IN_USE)
//   { withdraw }        the open request with this id is withdrawn by its proposer (an ended record's, engine/end.js);
//                        a request closed by then is left alone
//   { open }            after the inputs of the same list: the request opens, based on its fact's (or relation's)
//                        version now
// A relation this change made asks whoever its module's requestFor names (relation-kit.js), from the acting Position
// (the system when no controller made it). Self-coordination (DES §11, H196): a request from one hat of the entering
// session to another of its hats is granted when it opens, in the same item; nobody is asked. So is a request the
// system opens for a controller's entry to a hat of that controller's session (row 12's release request when one
// session holds the tower and the release owner: ADR 0174's "no extra click", its SELF release; H230), but only on the
// entry's own subject, the flight the controller typed on (H230 refined, STATE-MODEL-PLAN-S2 questions.md Q1: H230 is
// the tower and owner session's own flight reaching the runway queue). A request the system opens on another subject,
// such as the release requests a switch to REQUIRED opens for the flights in the queue (effect row 30), is asked.
// A control offer granted this way does not wait for the check-in (H199 "combined Positions move at once": the aircraft
// already talks to this controller); a trigger of another kind, such as AIRBORNE, still waits.
// An answer's subject is its request's. A world event's request is asked as usual: no session entered it.
// One control offer at a time (ruling M17; 5-4-5, H205): opening a request on a flight's control withdraws every other
// open or standing-by control request on that flight in the same item, so `FC X` then `FC Y` (or `HO Y`) leaves the
// one offer, to Y.

const { recordOf, put, freshId } = require('./world.js');
const { target, runStep, ctxFor, versionOf } = require('./step.js');
const { openRequest: newRequest, answerRequest, isOpen, compareIds } = require('../requests.js');
const { splitRecord } = require('../effects/split-record.js');
const { callsignOf, callsignHolder } = require('./callsigns.js');
const { codeHeldBy } = require('../world-reads.js');
const { RELATIONS } = require('../relations/index.js');
const { linkOf } = require('../ship-aircraft/record.js');
const { newShipAircraft } = require('../record.js');
const { afterSplit } = require('../ship-aircraft/follow-flight.js');
const { refuse, isRefusal } = require('../refusal.js');

/** Effects may run four deep (DES §5.3 depth guard): the entry's change is depth 0. */
const MAX_DEPTH = 4;
const SELF = 'self-coordination (DES §11)';
/** The fact whose open requests are handoff offers (authority.js, effects/rows-handoff.js). */
const OFFERED_FACT = 'control';

/** A derived input's refusal as the entry's: same code and keys, the row named in front of the detail (Q28). */
function asEntryRefusal(row, refusal) {
  const { refusal: code, detail, ...rest } = refusal;
  return refuse(code, { ...rest, detail: `effect ${row}: ${code}${detail ? ` (${detail})` : ''}` });
}

/**
 * Run a derived input (row `d.row`) and everything it causes.
 * @returns {object} the draft | Refusal
 */
function stepDerived(draft, d, env, depth) {
  if (depth > MAX_DEPTH) return refuse('EFFECT_LOOP', { detail: `effect ${d.row}: more than ${MAX_DEPTH} effects deep` });
  const subject = recordOf(draft.world, d.input.subjectId);
  if (!subject) return asEntryRefusal(d.row, refuse('UNKNOWN_SUBJECT', { detail: String(d.input.subjectId) }));
  const tgt = target(draft.world, d.input, subject);
  if (isRefusal(tgt)) return asEntryRefusal(d.row, tgt);
  const done = runStep(draft, d.input, tgt, env.ctx);
  if (isRefusal(done)) return asEntryRefusal(d.row, done);
  return follow(draft, done, env, depth);
}

/** The subject the entering controller worked on: its entry's, or its answered request's. */
function topSubject(top, world) {
  if (top.subjectId !== undefined) return top.subjectId;
  const answered = typeof top.requestId === 'string' && Object.hasOwn(world.requests, top.requestId) ? world.requests[top.requestId] : null;
  return answered ? answered.subjectId : null;
}

/**
 * The controller session that entered this item asks one of its own hats, from another, or through the system on the
 * entry's own subject (DES §11; H230 as Q1 refines it).
 */
function selfCoordinated(req, top, world) {
  const hats = top.source === 'controller' && Array.isArray(top.sessionHats) ? top.sessionHats : [];
  if (!hats.includes(req.to)) return false;
  if (hats.includes(req.from)) return true;
  return req.from === 'system' && req.subjectId === topSubject(top, world);
}

/** A self-coordinated offer of control without its check-in trigger (H199; see the head). */
function atOnce(req) {
  const { kind, args } = req.transition;
  if (req.fact !== OFFERED_FACT || kind !== 'agree' || args.trigger !== 'CHECK_IN') return req;
  return { ...req, transition: { kind, args: { ...args, trigger: null } } };
}

/**
 * Open a request (`spec` = { subjectId, fact | relation, transition, from, to }), granted at once when self-coordinated.
 * @returns {object} the draft | Refusal (the self-granted transition refused)
 */
function openRequest(draft, spec, env, depth) {
  const basedOnVersion = versionOf(draft.world, spec);
  if (basedOnVersion === null) throw new Error(`openRequest: nothing to base a request on ${JSON.stringify(spec)}`);
  const req = newRequest({ id: freshId(env.ctx, 'r', draft.world.requests), ...spec, basedOnVersion });
  const ref = { type: 'request', id: req.id };
  const opened = put(withdrawOffers(draft, req), ref, req);
  if (!selfCoordinated(req, env.top, draft.world)) return opened;
  const own = atOnce(req);
  const answered = answerRequest(own, { hat: req.to, answer: 'grant' });
  if (isRefusal(answered)) throw new Error(`self-coordination: ${JSON.stringify(answered)}`);
  return stepDerived(put(opened, ref, answered.request), { row: SELF, input: answered.apply }, env, depth + 1);
}

/** M17: a new control request withdraws the flight's other open control requests (each by its own proposer). */
function withdrawOffers(draft, req) {
  if (req.fact !== OFFERED_FACT) return draft;
  const others = Object.values(draft.world.requests)
    .filter(r => r.subjectId === req.subjectId && r.fact === OFFERED_FACT && isOpen(r))
    .sort((a, b) => compareIds(a.id, b.id));
  let d = draft;
  for (const r of others) {
    const answered = answerRequest(r, { hat: r.from, answer: 'withdraw' });
    if (isRefusal(answered)) throw new Error(`withdraw ${r.id}: ${JSON.stringify(answered)}`);
    d = put(d, { type: 'request', id: r.id }, answered.request);
  }
  return d;
}

/** The request a relation the change made asks for (requestFor), as an open spec, or null. */
function askedBy(change, world, ctx) {
  if (change.relation === undefined || change.from !== null) return null;
  const mod = RELATIONS[change.relation];
  const ask = mod.requestFor ? mod.requestFor(change.to, ctx) : null;
  if (!ask) return null;
  const from = change.input.source === 'controller' ? change.input.hat : 'system';
  return { subjectId: change.subjectId, relation: { kind: mod.kind, id: change.to.id }, transition: ask.transition, from, to: ask.to };
}

/** A ship aircraft tied to something else (a `link` Derived: only the keys that change). */
function relink(draft, { subjectId, ...changes }) {
  const ref = { type: 'link', subjectId };
  return put(draft, ref, { ...linkOf(recordOf(draft.world, subjectId)), ...changes });
}

/** A new ship aircraft (an `aircraft` Derived; ship-aircraft/visitor.js). */
function makeAircraft(draft, spec, ctx) {
  const id = freshId(ctx, 'sa', draft.world.shipAircraft ?? {});
  return put(draft, { type: 'record', subjectId: id }, newShipAircraft({ ...spec, id }));
}

/** A record's life, ENDED (a `life` Derived). */
function endLife(draft, { subjectId, state, reason, lead }) {
  const life = lead === undefined ? { state, reason } : { state, reason, lead };
  return put(draft, { type: 'life', subjectId }, life);
}

/**
 * The records a split makes (a `create` Derived). A member whose callsign another live flight holds is CALLSIGN_IN_USE
 * and the split is refused (local: one live record per callsign, engine/callsigns.js; mid review R1 I4). A member whose
 * beacon another ACTIVE flight holds now leaves with no code (split-record.js; end review R3a M5).
 */
function createRecords(draft, { from, members }, ctx) {
  let d = draft;
  for (const member of members) {
    const heldBy = callsignHolder(d.world, member.callsign);
    if (heldBy) return refuse('CALLSIGN_IN_USE', { heldBy, detail: callsignOf(member.callsign) });
    const beaconTaken = codeHeldBy(d.world, member.beacon, ctx.lookups) !== null; // R3a M5 (split-record.js)
    const record = splitRecord(member, d.world.flights[from], freshId(ctx, 'f', d.world.flights), beaconTaken);
    d = put(d, { type: 'record', subjectId: record.id }, record);
    for (const x of afterSplit(d.world, member.flightId, record.id)) d = relink(d, x.link);
  }
  return d;
}

/** The open request `id` withdrawn by its proposer (a `withdraw` Derived). */
function withdraw(draft, id) {
  const req = Object.hasOwn(draft.world.requests, id) ? draft.world.requests[id] : null;
  if (!req || !isOpen(req)) return draft;
  const answered = answerRequest(req, { hat: req.from, answer: 'withdraw' });
  if (isRefusal(answered)) throw new Error(`withdraw ${id}: ${JSON.stringify(answered)}`);
  return put(draft, { type: 'request', id }, answered.request);
}

/**
 * Apply a list of Derived (no `refuse` or `replace` in it): inputs, lives, links, ship aircraft, records and withdrawals in order, then the
 * requests `asked` and the list's opens.
 * @returns {object} the draft | Refusal
 */
function runDerived(draft, derived, env, depth, asked = []) {
  let d = draft;
  for (const x of derived) {
    if (x.input) d = stepDerived(d, x, env, depth + 1);
    else if (x.life) d = endLife(d, x.life);
    else if (x.link) d = relink(d, x.link);
    else if (x.aircraft) d = makeAircraft(d, x.aircraft, env.ctx);
    else if (x.create) d = createRecords(d, x.create, env.ctx);
    else if (x.withdraw) d = withdraw(d, x.withdraw);
    else if (!x.open) throw new Error(`effect ${x.row}: unknown Derived ${JSON.stringify(x)}`);
    if (isRefusal(d)) return d;
  }
  for (const spec of [...asked, ...derived.filter(x => x.open).map(x => x.open)]) {
    d = openRequest(d, spec, env, depth);
    if (isRefusal(d)) return d;
  }
  return d;
}

/**
 * Step 6 for one applied change.
 * @param {object} before the draft before the change (a `replace` goes back to it)
 * @param {{ draft, change }} done runStep's answer
 * @returns {object} the draft | Refusal
 */
function follow(before, { draft, change }, env, depth) {
  const here = ctxFor(env.ctx, draft.world, change.input);
  const derived = env.effectsOf(change, draft.world, here);
  const [first] = derived;
  if (first && first.refuse) return first.refuse;
  if (first && first.replace) return openRequest(before, first.replace.open, env, depth);
  const asked = askedBy(change, draft.world, here);
  return runDerived(draft, derived, env, depth, asked ? [asked] : []);
}

module.exports = { stepDerived, follow, runDerived };
