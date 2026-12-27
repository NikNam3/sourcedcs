'use strict';

// The world feed (STATE-MODEL-PLAN-S2 Task 10; docs/wip/DES-STATE-MODEL.md §5.9; S5; questions.md Q27, Q29, Q33,
// Q35-Q37): what the world tells the flight store, once a second.
//   onTracks()  the picture: every track in the track store passes the track view once (`trackView.trackOf`, the one
//               sample a pass: the turn window and every lookup of the pass read it; a track that left is forgotten),
//               then the bindings (bindings.js; a flight whose track is gone or has had no return for too long gets
//               `radarId lost`), then each ACTIVE flight's contact and track events (track-events.js)
//   tick()      onTracks(), then the clock (clock-events.js): the void times, the ships' windows and decks (flight/ship/now-due.js), `store.recheck()` over every ACTIVE flight
//               (triggers and voids, Q29), `store.staffingChanged()` (the H189 revert once the H190 grace is over,
//               Q33), the permissions to enter an airspace that are over or due (airspace/grants.js), then the NO_PARTY ends
//   bindByHand(flightId, trackId), handBound(flightId)  bindings.js, for flight-bind (Task 12, Q37)
// Every world input goes through world-send.js (a refusal is logged once and not retried in a loop). The ticker is
// `{ name: 'flight-recheck', periodMs: 1000, tick }` for app/tickers.js buildTickers (Task 14).

const { createBindings, trackOfFlight } = require('./bindings.js');
const { trackInputs, lostInputs, regainedInputs } = require('./track-events.js');
const { voidInputs, createNoParty } = require('./clock-events.js');
const { createWorldSend } = require('./world-send.js');
const { overEntries, dueGrants } = require('../../airspace/grants.js');
const { dueAtShips } = require('../../flight/ship/now-due.js');
const { ROLES } = require('../../facility/roles.js');

const TICK_MS = 1000;
const DEPS = ['store', 'trackStore', 'trackView', 'tracker', 'lookupsFor', 'airspaces', 'clock', 'wallClock', 'log'];

const activeFlights = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE');

/**
 * @param {{ store, trackStore: { getAll(), get(id) }, trackView: { trackOf(track), forget(trackId) },
 *   tracker: object (tracker/index.js), lookupsFor: (world) => object, airspaces: object (airspace/areas.js), clock: { now() } (mission time), wallClock: { now() }, log: { warn } }} deps
 * @returns {{ tick(): void, onTracks(): void, bindByHand(flightId, trackId): true|object, handBound(flightId): boolean }}
 */
function createWorldFeed(deps) {
  const missing = DEPS.filter(k => deps[k] === undefined || deps[k] === null);
  if (missing.length) throw new Error(`createWorldFeed: missing ${missing.join(', ')}`);
  const { store, trackStore, trackView, tracker, lookupsFor, airspaces, clock, wallClock, log } = deps;
  const bindings = createBindings({ store, trackStore, tracker, viewOf: trackView.viewOf, lookupsFor, wallClock, log });
  const trackSend = createWorldSend({ store, log });
  const clockSend = createWorldSend({ store, log });
  const noParty = createNoParty();
  let seen = new Set();      // track ids the view has a memory of

  /**
   * A flight back on its track is identified by the automation at a Center, whose label is tied to the assigned code
   * (5-3-3 d), and where no radar is asked: nobody looks at one there who could.
   */
  function isIdentifiedByItself(fl) {
    const { holder } = fl.facts.control.values;
    return tracker.returnsOf(fl) === null || (holder !== null && lookupsFor(store.world()).roleOf(holder) === ROLES.CTR);
  }

  /** One sample per track (see the head); the tracks that left are forgotten. */
  function sample(tracks) {
    const views = new Map();
    for (const track of tracks) views.set(String(track.id), trackView.trackOf(track));
    for (const id of seen) if (!views.has(id)) trackView.forget(id);
    seen = new Set(views.keys());
    return views;
  }

  /** The inputs of one flight, each asked for against the world as the one before left it, each tried once a pass. */
  function sendFor(flightId, inputsOf) {
    const tried = new Set();
    for (;;) {
      const fl = store.world().flights[flightId];
      if (!fl || fl.life.state !== 'ACTIVE') return;
      const next = inputsOf(fl).find(input => !tried.has(`${input.fact}.${input.kind}`));
      if (!next) return;
      tried.add(`${next.fact}.${next.kind}`);
      trackSend.send(next);
    }
  }

  function onTracks() {
    const tracks = trackStore.getAll();
    const views = sample(tracks);
    const { gone, lost } = bindings.reconcile(tracks, views);
    for (const id of gone) {     // the track store dropped their tracks: lost, then unbound
      sendFor(id, lostInputs);
      bindings.drop(id);
    }
    for (const id of lost) sendFor(id, lostInputs);
    for (const fl of activeFlights(store.world())) {
      const t = trackOfFlight(fl);
      if (t !== null && isIdentifiedByItself(fl)) sendFor(fl.id, regainedInputs);
      const view = t !== null ? views.get(t) : undefined;
      if (view) sendFor(fl.id, (f) => trackInputs(f, view));
    }
    trackSend.endPass();
  }

  /** The permissions over, then those due: a flight booked in two blocks gets the second as the first one ends. */
  function airspaceEvents() {
    const { track } = lookupsFor(store.world());
    for (const input of overEntries(store.world(), airspaces, track)) clockSend.send(input);
    for (const input of dueGrants(store.world(), airspaces)) clockSend.send(input);
  }

  /** The ships' windows and decks: each input asked for against the world as the one before left it, each tried once a pass. */
  function shipEvents() {
    const tried = new Set();
    for (;;) {
      const world = store.world();
      const next = dueAtShips(world, lookupsFor(world), clock.now()).find(input => !tried.has(JSON.stringify(input)));
      if (!next) return;
      tried.add(JSON.stringify(next));
      clockSend.send(next);
    }
  }

  function clockEvents() {
    for (const input of voidInputs(store.world(), clock.now())) clockSend.send(input);
    shipEvents();
    store.recheck();
    store.staffingChanged();
    airspaceEvents();
    const world = store.world();
    for (const id of noParty.due(world, store.views(), lookupsFor(world), clock.now())) {
      clockSend.send({ source: 'world', end: { subjectId: id, reason: 'NO_PARTY' } });
    }
    clockSend.endPass();
  }

  function tick() {
    onTracks();
    clockEvents();
  }

  return { tick, onTracks, bindByHand: bindings.bindByHand, handBound: bindings.handBound };
}

/** @returns {{ name: string, periodMs: number, tick: Function }} the 1 Hz ticker for buildTickers */
function flightRecheckTicker(feed) {
  return { name: 'flight-recheck', periodMs: TICK_MS, tick: () => feed.tick() };
}

module.exports = { createWorldFeed, flightRecheckTicker, TICK_MS };
