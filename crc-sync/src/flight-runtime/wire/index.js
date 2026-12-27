'use strict';

// The flight wire family (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.7, §8; questions.md Q41).
//   handles(type)              the hub dispatches a client message here when this answers true (like the radio relay)
//   handle(session, msg)       `{ ack, frames }`. `ack` goes to the sender alone: the flight-ack, or for flight-resync the
//                              session's flight-snapshot, for flight-suggest the flight-suggestions. `frames` are the change frames the store raised while the
//                              message was handled; the hub delivers them after the ack, through WsHub#deliverEfsp
//                              (Q41: the ack before the delta, and every session gets the one delta; nothing else
//                              sends them). Only the session's own hats (staffing.hatsOf) may be named: any other is
//                              UNKNOWN_POSITION. A clientMutationId this controller already sent (replay.js: keyed
//                              by controller and clientMutationId, 10 min, 5000) applies nothing and answers the first
//                              ack; a shape or hat refusal is not remembered.
//                              A refusal is scoped to what the session sees (refusal-scope.js; end review R3b M2). Every
//                              message runs under one guard (R3b M3, the old Board's S-ARCH-7): a throw is logged and
//                              answered INTERNAL_ERROR (a kept code, wire/refusals.js), never remembered, and the
//                              frames the store raised before it are delivered after the ack all the same; the process
//                              stays up
//   snapshotFor(session)       the session's flight-snapshot; it becomes the session's base for the next delta
//   filterForSession(s, frame) the per-session frame for a change frame (frames.js): the session's flight-delta against
//                              its base; a flight-snapshot when it has no base yet, its hats changed (a sign-on or a
//                              cover: Review Focus 3), the epoch moved or the mission was reset (S6, Review Focus 5);
//                              null for a tick or a stale frame that changes nothing for it. A store change always
//                              answers a delta, empty when nothing of it is the session's, so the session's flightSeq
//                              follows the heartbeat's. Any other frame is answered as it came
//   heartbeat()                `{ flightSeq, flightEpoch }` for the hub's heartbeat; a client behind by two beats sends
//                              flight-resync
//   tick()                     the 1 Hz check (DES §5.7 "a 1 Hz clock check"): one tick frame to the sinks; a session
//                              gets a delta only when something it is sent (options, sections, a record's plan block)
//                              changed
//   onFrames(fn)               the sink for change frames raised outside a handle (the world feed, the plan link, a
//                              recheck, a reset, a tick); Task 14 points it at WsHub#deliverEfsp. Returns unsubscribe
// A session is the hub's session object: `controllerId` names the controller staffing.hatsOf reads. The wire keeps one
// base per session (a WeakMap), so a closed session is forgotten with its object.

const { refuse } = require('../../flight/refusal.js');
const { handles, checkMessage } = require('./messages.js');
const { HANDLERS } = require('./handle.js');
const { createCommands } = require('../commands.js');
const { ackFrame, snapshotFrame, deltaFrame, suggestionsFrame, changeFrame, changeOf } = require('./frames.js');
const { sessionView, recentItems, deltaItems } = require('./session-view.js');
const { snapshotBody, deltaBody, isEmptyBody } = require('./view-diff.js');
const { createReplayCache } = require('../../wire/replay.js');
const { scopeRefusal } = require('./refusal-scope.js');
const { hatsSeeing } = require('./session-view.js');
const { shipAircraftShown, flightsAtShips } = require('./ship-view.js');
const { suggestLine } = require('../../flight/suggest/index.js');
const log = require('../../log').logger('flight-wire');

// The guard's answer (R3b M3): a server fault, not a refusal of the request, so not a flight/refusal.js code.
const INTERNAL_ERROR = Object.freeze({ refusal: 'INTERNAL_ERROR', detail: 'internal error: the message was not applied' });

const DEPS = ['store', 'staffing', 'directory', 'planLink', 'codes', 'lookupsFor', 'clock', 'wallClock', 'feed'];
const NEEDS = { staffing: ['hatsOf'], planLink: ['filedOf', 'planNoteOf', 'adopt'], codes: ['allocate', 'release'],
  clock: ['now'], wallClock: ['now'], feed: ['bindByHand'] };

function checkDeps(deps) {
  const missing = DEPS.filter(k => deps[k] === undefined || deps[k] === null);
  if (missing.length) throw new Error(`createFlightWire: missing ${missing.join(', ')}`);
  for (const [dep, fns] of Object.entries(NEEDS)) {
    for (const fn of fns) if (typeof deps[dep][fn] !== 'function') throw new Error(`createFlightWire: ${dep}.${fn} is required`);
  }
  if (typeof deps.lookupsFor !== 'function') throw new Error('createFlightWire: lookupsFor is (world) => Lookups');
}

const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const isText = (x) => typeof x === 'string' && x.length > 0;

/**
 * @param {{ store, staffing: { hatsOf }, directory, planLink: { filedOf, planNoteOf, adopt }, codes: CodeAllocator,
 *   lookupsFor: (world) => Lookups, clock: { now() }, wallClock: { now() }, feed: { bindByHand } }} deps `clock` is
 *   mission time (ADR 0079), `wallClock` the replay cache's retry window (replay.js);
 *   `planLink.adopt({ hat, create }) -> create` gives a controller's create its planRef (Task 11); `feed.bindByHand
 *   (flightId, trackId) -> true | Refusal` is the world feed's hand binding (Task 10, questions.md Q37). `commands`
 *   (commands.js) is the runtime's one set; without it the wire makes its own over the same deps
 */
function createFlightWire(deps) {
  checkDeps(deps);
  const { store, staffing, directory, planLink, lookupsFor, clock } = deps;
  const commands = deps.commands ?? createCommands(deps);
  const bases = new WeakMap();
  const replays = createReplayCache({ wallClock: deps.wallClock });
  const sinks = new Set();
  let captured = null;

  const sync = () => ({ seq: store.seq, epoch: store.epoch, missionId: store.missionId });
  function raise(frame) {
    if (captured) captured.push(frame);
    else for (const fn of sinks) fn(frame);
  }
  store.onChange((change) => raise(changeFrame(sync(), 'change', change.items)));
  store.onReset(() => raise(changeFrame(sync(), 'reset')));

  const hatsOfSession = (session) => (session && isText(session.controllerId) ? [...staffing.hatsOf(session.controllerId)] : []);

  function viewFor(hats) {
    const world = store.world();
    return sessionView({ world, hats, marks: store.views(), lookups: lookupsFor(world), now: clock.now(), directory, planLink,
      probeOf: deps.probe ? deps.probe.probeOf : null, aheadOf: deps.ahead ? deps.ahead.aheadOf : null,
      coastOf: deps.tracker ? deps.tracker.coastOf : null, listRowsOf: deps.listRowsOf ?? null });
  }

  function snapshotFor(session) {
    const s = sync();
    const view = viewFor(hatsOfSession(session));
    bases.set(session, { epoch: s.epoch, seq: s.seq, view });
    return snapshotFrame(s, snapshotBody(view, recentItems(view, store.items)));
  }

  function filterForSession(session, frame) {
    const change = changeOf(frame);
    if (!change) return frame;
    const base = bases.get(session);
    const hats = hatsOfSession(session);
    if (change.kind === 'reset' || !base || base.epoch !== store.epoch || !sameList(base.view.hats, hats)) return snapshotFor(session);
    if (change.kind === 'change' && frame.flightSeq <= base.seq) return null;   // the base already holds it
    const next = viewFor(hats);
    const body = deltaBody(base.view, next, deltaItems(change.items, base.view, next, store.items));
    if (change.kind === 'tick' && isEmptyBody(body)) return null;
    base.view = next;
    base.seq = Math.max(base.seq, frame.flightSeq);
    return deltaFrame({ seq: frame.flightSeq, epoch: frame.flightEpoch }, body);
  }

  /** What the session sees, for scoping the refusal of `m` (refusal-scope.js). */
  function scopeOf(m, hats) {
    const world = store.world();
    const atShip = new Set([...shipAircraftShown(world, hats, directory).map(a => a.id), ...flightsAtShips(world, hats, directory)]);
    const ctx = { now: clock.now(), lookups: lookupsFor(world) };
    const marks = store.views();
    const request = isText(m.requestId) && Object.hasOwn(world.requests, m.requestId) ? world.requests[m.requestId] : null;
    return {
      world,
      subjectId: isText(m.subjectId) ? m.subjectId : (request ? request.subjectId : null),
      isFlight: (id) => Object.hasOwn(world.flights, id),
      sees: (id) => atShip.has(id) || hatsSeeing(world, id, hats, marks, directory, ctx).length > 0,
      callsignOf: (id) => (Object.hasOwn(world.flights, id) ? world.flights[id].callsign ?? null : null),
    };
  }

  /** The words valid now for a subject the session sees: asked again, answered afresh, never remembered. */
  function suggest(m, hats) {
    const { world, sees } = scopeOf(m, hats);
    if (!sees(m.subjectId) && !Object.hasOwn(world.places, m.subjectId)) {
      return ackFrame(m.clientMutationId, { ok: false, refusal: refuse('UNKNOWN_SUBJECT', { detail: m.subjectId }) });
    }
    const ctx = { now: clock.now(), lookups: lookupsFor(world) };
    const parts = suggestLine(world, m.subjectId, m.hat, hats, ctx, m.text ?? '');
    if (m.text) return suggestionsFrame(m, store.seq, parts);
    return suggestionsFrame(m, store.seq, parts.map(p => ({ ...p, words: [...p.words, ...commands.sayWords(m.subjectId, hats)] })));
  }

  function apply(session, msg) {
    if (msg.type === 'flight-resync') return { ack: snapshotFor(session), frames: [] };
    const cmid = isText(msg.clientMutationId) ? msg.clientMutationId : null;
    const checked = checkMessage(msg);
    if (checked.refusal) return { ack: ackFrame(cmid, { ok: false, refusal: checked.refusal }), frames: [] };
    const m = checked.msg;
    const hats = hatsOfSession(session);
    if (!hats.includes(m.hat)) {
      return { ack: ackFrame(cmid, { ok: false, refusal: refuse('UNKNOWN_POSITION', { detail: `${m.hat} is not a hat of this session` }) }), frames: [] };
    }
    if (m.type === 'flight-suggest') return { ack: suggest(m, hats), frames: [] };
    const replayed = replays.get(session.controllerId, cmid);
    if (replayed) return { ack: ackFrame(cmid, replayed), frames: [] };   // applied once already (ADR 0081)
    captured = [];
    const outcome = HANDLERS[m.type](commands, m, hats);
    const answer = outcome.ok ? outcome : { ok: false, refusal: scopeRefusal(outcome.refusal, scopeOf(m, hats)) };
    const frames = captured;
    captured = null;
    replays.set(session.controllerId, cmid, answer);
    return { ack: ackFrame(cmid, answer), frames };
  }

  function handle(session, msg) {
    try {
      return apply(session, msg);
    } catch (e) {
      const frames = captured ?? [];   // what the store did before the throw is delivered all the same, after the ack
      captured = null;
      log.error('a flight message threw: answered INTERNAL_ERROR', { type: msg && msg.type,
        controllerId: session && session.controllerId, error: e && e.message, stack: e && e.stack });
      const cmid = msg && isText(msg.clientMutationId) ? msg.clientMutationId : null;
      return { ack: ackFrame(cmid, { ok: false, refusal: INTERNAL_ERROR }), frames };
    }
  }

  return {
    handles,
    handle,
    snapshotFor,
    filterForSession,
    heartbeat: () => ({ flightSeq: store.seq, flightEpoch: store.epoch }),
    tick: () => raise(changeFrame(sync(), 'tick')),
    onFrames(fn) { sinks.add(fn); return () => sinks.delete(fn); },
  };
}

module.exports = { createFlightWire };
