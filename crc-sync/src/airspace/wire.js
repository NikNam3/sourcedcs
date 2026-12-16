'use strict';

// The airspace messages of a session (messages.js). The hub asks `frameFor(session)` once a second and after everything that may have
// changed something, and sends what it answers; the views are whole lists, so nothing has to be counted or asked for again.

const { viewFor } = require('./view.js');
const { timesAt } = require('./times.js');
const { CHANGE, isWellFormed, ackFrame, snapshotFrame, deltaFrame } = require('./messages.js');
const { createReplayCache } = require('../flight-runtime/wire/replay.js');

const MALFORMED = Object.freeze({ ok: false, refusal: { refusal: 'BAD_ARGS', detail: 'not an airspace change' } });

/**
 * @param {object} d
 * @param {object} d.areas areas.js  @param {{ run(session, change): Promise<object> }} d.changes changes.js
 * @param {(session) => string[]} d.hatsOf  @param {() => object} d.world the flight world
 * @param {(flightId) => { lat, lon, altFt }|null} d.pointOf where a flight's track is
 * @param {{ now() }} d.clock mission time  @param {{ now() }} d.wallClock real time
 * @returns {{ handles(type): boolean, handle(session, msg): Promise<object>, snapshotFor(session): object, frameFor(session): object|null }}
 *   `handle` answers the ack; `frameFor` a snapshot when the session has none yet, its Positions or the areas changed, a delta when
 *   anything else did, else null
 */
function createAirspaceWire({ areas, changes, hatsOf, world, pointOf, clock, wallClock }) {
  const sent = new WeakMap();        // session -> { whole, rest }: what its last frames were built from
  const answered = createReplayCache({ wallClock });
  const underWay = new Map();        // controller and clientMutationId -> the promise of its outcome

  function look(session) {
    const hats = hatsOf(session);
    const view = viewFor(hats, { areas, world: world(), pointOf, times: timesAt({ missionNow: clock.now(), realNow: wallClock.now() }) });
    const { areas: _areas, ...rest } = view;
    return { view, whole: JSON.stringify([areas.version(), view.state === 'NONE', hats]), rest: JSON.stringify(rest) };
  }

  function snapshotFor(session) {
    const { view, whole, rest } = look(session);
    sent.set(session, { whole, rest });
    return snapshotFrame(view);
  }

  function frameFor(session) {
    const before = sent.get(session);
    const { view, whole, rest } = look(session);
    if (before?.whole === whole && before.rest === rest) return null;
    sent.set(session, { whole, rest });
    return before?.whole === whole ? deltaFrame(view) : snapshotFrame(view);
  }

  /** The outcome of a change, made once however often it is sent (docs/adr/0081). */
  function outcomeOf(session, { clientMutationId, change }) {
    const who = session.controllerId;
    const key = JSON.stringify([who, clientMutationId]);
    const known = answered.get(who, clientMutationId) ?? underWay.get(key);
    if (known) return known;
    const making = changes.run(session, change).then((outcome) => { answered.set(who, clientMutationId, outcome); return outcome; })
      .finally(() => underWay.delete(key));
    underWay.set(key, making);
    return making;
  }

  return {
    handles: (type) => type === CHANGE,
    async handle(session, msg) {
      const id = typeof msg.clientMutationId === 'string' ? msg.clientMutationId : null;
      return ackFrame(id, isWellFormed(msg) ? await outcomeOf(session, msg) : MALFORMED);
    },
    snapshotFor,
    frameFor,
  };
}

module.exports = { createAirspaceWire };
