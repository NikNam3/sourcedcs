'use strict';

// Undo (docs/wip/DES-STATE-MODEL.md §5.3, §7; H95, H211; STATE-MODEL-PLAN-S1 Task 14): the inverse of a controller's own
// item, with all its effects, as one new item. All or nothing:
//   NOT_UNDOABLE     the item was not a controller's (a world event, a pilot's, a trigger has no inverse), or another
//                    hat's
//   UNDO_SUPERSEDED  anything the item changed is no longer as the item left it (a later entry of anyone, H95): every
//                    change's current value must equal its `to`, the whole snapshot (a fact's version included), and
//                    nothing is restored, not even the untouched part. A later change the item's refs do not see
//                    supersedes it too (final review 3 #1; DES §5.1 life, §5.4): a request or relation outside the item
//                    that names a record or relation the undo would remove; an open request outside the item based on
//                    a fact or relation the undo would write (it was opened on what the item left); a fact of a record
//                    that ended since (only the item's own ending is undone); a record the undo reopens whose
//                    callsign another live flight holds now (STATE-MODEL-PLAN-S2 Task 2, questions.md Q14: one live
//                    record per callsign, callsigns.js); a flight the undo reopens or re-clears whose bound code another
//                    flight holds now, "<callsign> holds <code> now" (ADR 0175 §7, Q35; mid review R2 I2); an item
//                    that moved a plan with a planRef to a status the outbox sends the SOT (ACTIVE, CLOSED, CANCELLED,
//                    PURGED; plans/status-outbox.js), "plan <planRef> is <status> at the SOT": the SOT takes no way
//                    back (its status order, ADR 0169 amendment), so the record would leave the SOT's plan for good;
//                    the controller amends instead (local, DES §7; end review R3a I1 (a))
//   the fact's own   a state the undo would bring back may not stand as the world is now (fact-kit.js `mayStand`): a
//                    catapult back to LAUNCHING across a landing area in use
// A record is compared without its `bindings`: the store writes them outside history (S5, Q14), so a binding made since
// supersedes nothing, and undoing a create removes the record with its binding.
// Otherwise every change's `from` comes back: a fact or life as it was (a JOINED member reopens), a relation, request
// or record the item made is removed. The new item's cause is `{ undo: item.id }`; its changes go from the item's `to`
// to what undo wrote.
// Versions only grow (ruling M16): a fact or relation comes back with its `from` state and values at the current
// version + 1, so a version number always names one content and an entry based on the undone version is STALE_FACT.
// Undos in a row (`onlyUndoneSince`): when every item since this one that changed what it changed was an undo or was
// undone (undo-pick.js undoneSince), the content is as the item left it at a higher version; then the versions are
// not compared, only the content (H226 kept: the undo still writes the current version + 1).
// An open request the undo brings back is re-based on the new version of the fact or relation it restored, since that
// version holds the content the request was based on.
// Then steps 7 and 8 run on what undo wrote (settle.js, as recheck does): a trigger the restored facts meet moves
// control, in the same new item.

const { refuse, isRefusal } = require('../refusal.js');
const { sameValues } = require('../facts/values-check.js');
const { recordOf, readRef, writeRef, keyOf, changesOf } = require('./world.js');
const { versionOf } = require('./step.js');
const { settle } = require('./settle.js');
const { effectsOf: shippedEffects } = require('../effects/index.js');
const { isOpen, rebase, compareIds } = require('../requests.js');
const { callsignHolder } = require('./callsigns.js');
const { codeHeldBy } = require('../world-reads.js');
const { REGISTRY } = require('../record-shape.js');
const { allOf, takenBy, flightOfShipAircraft } = require('../ship-aircraft/reads.js');

const VERSIONED = ['fact', 'relation'];
/** The plan states the outbox sends the SOT (plans/status-outbox.js; DES §5.2 plan, §5.9). */
const SENT_PLAN = Object.freeze(['ACTIVE', 'CLOSED', 'CANCELLED', 'PURGED']);

/** What undo writes for change `c` (M16: a fact or relation at a new version, above the one it has now). */
const restored = (c, now) => (c.from !== null && VERSIONED.includes(c.ref.type) ? { ...c.from, version: (now?.version ?? c.to.version) + 1 } : c.from);

/** The key of what a request is based on. */
const basisOf = (req) => (req.relation ? keyOf({ type: 'relation', id: req.relation.id }) : keyOf({ type: 'fact', subjectId: req.subjectId, fact: req.fact }));

const name = (ref) => [ref.type, ref.subjectId ?? ref.id, ref.fact].filter(Boolean).join(' ');

/** What undo compares of a change's value: a record without its bindings (S5, Q14), anything else whole; a fact or relation
 *  without its version when only undos came between (`versionFree`). */
const comparable = (ref, value, versionFree = false) => {
  if (value === null || value === undefined) return value;
  if (versionFree && VERSIONED.includes(ref.type)) { const { version, ...rest } = value; return rest; }
  if (ref.type !== 'record') return value;
  const { bindings, ...rest } = value;
  return rest;
};

/** A record the item ended that the undo would reopen beside another ACTIVE flight with its callsign (Q14), as a detail. */
function callsignTaken(world, item) {
  for (const c of item.changes) {
    const was = c.ref.type === 'callsign' ? callsignHolder(world, c.from.callsign, c.ref.subjectId) : null;
    if (was) return `${was} holds ${c.from.callsign} now`;
    if (c.ref.type !== 'life' || c.from?.state !== 'ACTIVE' || c.to?.state !== 'ENDED') continue;
    const fl = world.flights[c.ref.subjectId];
    const other = fl ? callsignHolder(world, fl.callsign, fl.id) : null;
    if (other) return `${other} holds ${fl.callsign} now`;
  }
  return null;
}

/** The flights whose bound code the undo may change: a record it reopens or restores, a clearance it restores. */
const codeSubjects = (item) => [...new Set(item.changes.filter(c => (c.ref.type === 'life' && c.from?.state === 'ACTIVE')
  || c.ref.type === 'squawk' || (c.ref.type === 'record' && c.from !== null) || (c.ref.type === 'fact' && c.ref.fact === 'clearance'))
  .map(c => c.ref.subjectId))].sort(compareIds);

/**
 * An ACTIVE flight in `next` (the world as the undo wrote it) bound to a code (`clearance.values.code ?? beacon`,
 * questions.md Q35) that another flight holds now (world-reads.js `codeHeldBy` over `world`), as a detail, or null
 * (ADR 0175 §7: two flights never bind one code; the code twin of Q14; mid review R2 I2).
 */
function codeTaken(world, next, item, ctx) {
  for (const id of codeSubjects(item)) {
    const fl = next.flights[id];
    if (!fl || fl.life.state !== 'ACTIVE') continue;
    const code = fl.facts.clearance?.values?.code ?? fl.beacon;
    const holder = code ? codeHeldBy(world, code, ctx.lookups) : null;
    if (holder !== null && holder !== id) return `${world.flights[holder]?.callsign ?? holder} holds ${code} now`;
  }
  return null;
}

/** The plan fact before and after a change, or null when the change cannot move one (a plan fact, a record whole). */
function planPair(c) {
  if (c.ref.type === 'fact' && c.ref.fact === 'plan') return [c.from, c.to];
  if (c.ref.type === 'record') return [c.from?.facts?.plan ?? null, c.to?.facts?.plan ?? null];
  return null;
}

/** A plan the item moved to a status the SOT was sent (see the head), as a detail, or null. */
function planSent(item) {
  for (const c of item.changes) {
    const [from, to] = planPair(c) ?? [];
    if (!to || !SENT_PLAN.includes(to.state) || from?.state === to.state) continue;
    const ref = to.values?.planRef;
    if (typeof ref === 'string' && ref) return `plan ${ref} is ${to.state.toLowerCase()} at the SOT`;
  }
  return null;
}

/** The first refusal of a fact whose state the undo brings back in `next` (fact-kit.js `mayStand`), or null. */
function mayNotStand(next, written, ctx) {
  for (const { ref, to, value } of written) {
    if (ref.type !== 'fact' || value === null || value.state === to?.state) continue;
    const mod = REGISTRY[recordOf(next, ref.subjectId)?.kind]?.[ref.fact];
    const refusal = mod?.mayStand?.(value, { ...ctx, world: next, subjectId: ref.subjectId }) ?? null;
    if (refusal) return refusal;
  }
  return null;
}

/** A ship aircraft the undo brings back to a flight that is over, or beside another with its side number or its DCS unit, as a detail, or null. */
function aircraftProblem(next, written) {
  for (const { ref, value } of written) {
    const aircraft = value !== null && ['life', 'link'].includes(ref.type) ? next.shipAircraft?.[ref.subjectId] : null;
    if (aircraft?.life.state !== 'ACTIVE') continue;
    if (aircraft.flightId !== null && flightOfShipAircraft(next, aircraft.id) === null) return `flight ${aircraft.flightId} is over`;
    const other = takenBy(next, aircraft);
    if (other) return `${other.id} is ${other.side ?? `unit ${other.unit}`} now`;
  }
  return null;
}

/** The flights a relation names as parties. */
const flightsOf = (rel) => rel.parties.filter(p => typeof p.flightId === 'string').map(p => p.flightId);

/** A later change outside the item that the undo would contradict (see the head), as a detail, or null. */
function laterChange(world, item) {
  const inItem = new Set(item.changes.map(c => keyOf(c.ref)));
  const removed = item.changes.filter(c => c.from === null);
  const goneFlights = new Set(removed.filter(c => c.ref.type === 'record').map(c => c.ref.subjectId));
  const goneRelations = new Set(removed.filter(c => c.ref.type === 'relation').map(c => c.ref.id));
  const written = new Set(item.changes.filter(c => c.from !== null && VERSIONED.includes(c.ref.type)).map(c => keyOf(c.ref)));
  for (const req of Object.values(world.requests)) {
    if (inItem.has(keyOf({ type: 'request', id: req.id }))) continue;
    if (goneFlights.has(req.subjectId) || (req.relation && goneRelations.has(req.relation.id))) return `request ${req.id} names what the undo removes`;
    if (isOpen(req) && written.has(basisOf(req))) return `request ${req.id} is open on what the item left`;
  }
  for (const rel of Object.values(world.relations)) {
    if (inItem.has(keyOf({ type: 'relation', id: rel.id }))) continue;
    if (flightsOf(rel).some(id => goneFlights.has(id))) return `relation ${rel.id} names a record the undo removes`;
  }
  for (const a of allOf(world)) {
    if (!inItem.has(keyOf({ type: 'record', subjectId: a.id })) && goneFlights.has(a.flightId)) return `ship aircraft ${a.id} flies as what the undo removes`;
  }
  const endedHere = new Set(item.changes.filter(c => c.ref.type === 'life').map(c => c.ref.subjectId));
  const ended = item.changes.find(c => ['fact', 'link', 'callsign', 'squawk'].includes(c.ref.type) && !endedHere.has(c.ref.subjectId)
    && recordOf(world, c.ref.subjectId)?.life?.state === 'ENDED');
  return ended ? `${recordOf(world, ended.ref.subjectId).kind === 'flight' ? 'flight' : 'ship aircraft'} ${ended.ref.subjectId} ended since` : null;
}

/**
 * @param {object} world
 * @param {object} item a history item apply() answered
 * @param {string} hat the Position asking
 * @param {object} ctx the engine's ctx (lookups for the triggers, now, nextId)
 * @param {{ effectsOf?: Function, onlyUndoneSince?: boolean }} deps `effectsOf` replaces the shipped rows (the tests'
 *   throwaway rows), as in apply; `onlyUndoneSince` true when every later item on what this one changed was an undo or
 *   was undone (see the head)
 * @returns {{ world, item } | { refusal }}
 */
function undo(world, item, hat, ctx, deps = {}) {
  if (!item || item.source !== 'controller' || typeof hat !== 'string' || item.hat !== hat) {
    return refuse('NOT_UNDOABLE', { detail: item && item.source !== 'controller' ? `a ${item.source} item` : `not ${hat}'s` });
  }
  const free = deps.onlyUndoneSince === true;
  const moved = item.changes.find(c => !sameValues(comparable(c.ref, readRef(world, c.ref), free), comparable(c.ref, c.to, free)));
  if (moved) return refuse('UNDO_SUPERSEDED', { detail: `${name(moved.ref)} changed since ${item.id}` });
  const sent = planSent(item);
  if (sent) return refuse('UNDO_SUPERSEDED', { detail: sent });
  const later = laterChange(world, item) ?? callsignTaken(world, item);
  if (later) return refuse('UNDO_SUPERSEDED', { detail: `${later} (since ${item.id})` });
  const now = (c) => (VERSIONED.includes(c.ref.type) ? readRef(world, c.ref) : c.to);
  const written = item.changes.map(c => ({ ...c, to: now(c), value: restored(c, now(c)) }));
  let next = world;
  for (const c of [...written].reverse()) next = writeRef(next, c.ref, c.value);
  const standing = mayNotStand(next, written, ctx);
  if (standing) return standing;
  const code = codeTaken(world, next, item, ctx) ?? aircraftProblem(next, written);
  if (code) return refuse('UNDO_SUPERSEDED', { detail: `${code} (since ${item.id})` });
  const bumped = new Set(written.filter(c => c.value !== null && VERSIONED.includes(c.ref.type)).map(c => keyOf(c.ref)));
  for (const c of written) {
    if (c.ref.type !== 'request' || c.value === null || !isOpen(c.value) || !bumped.has(basisOf(c.value))) continue;
    c.value = rebase(c.value, versionOf(next, c.value));
    next = writeRef(next, c.ref, c.value);
  }
  const draft = { world: next, changes: written.map(({ ref, to, value }) => ({ key: keyOf(ref), ref, from: to, to: value })) };
  const env = { ctx, top: { source: 'controller', hat }, effectsOf: deps.effectsOf ?? shippedEffects };
  const settled = settle(draft, env, []);
  if (isRefusal(settled)) return settled;
  return { world: settled.world,
    item: { id: ctx.nextId('h'), at: ctx.now, source: 'controller', hat, cause: { undo: item.id }, changes: changesOf(settled) } };
}

module.exports = { undo };
