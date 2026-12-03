'use strict';

// Ties the SOT's sim answers to crc-sync (docs/adr/0167, docs/wip/DES-SSOT.md): `sim.time` into the mission clock
// (sim/sim-time-poll.js) and its theater into the mission picture (sim/mission-picture.js), `sim.mission` into the
// mission session (sim/mission-follower.js), and the collections' followers (app/sot-collections.js). One SOT client for
// all, built on start() from the injected env (src/sot.js).
// An injected clock (the soak's) is not polled, and an injected session (the soak's) is not followed: the soak names its
// own time and mission. wireMissionPicture is what a ready picture does, wireSessionRolls what a roll does.

const { createSot } = require('../sot');
const { startSimTimePoll } = require('../sim/sim-time-poll');
const { followMission } = require('../sim/mission-follower');
const { createMissionPicture } = require('../sim/mission-picture');
const { reportUnresolvedSelectors } = require('../efsp/position-coverage');
const log = require('../log').logger('app');

const fresh = (known) => Boolean(known && known.state === 'OK' && !known.old);

/**
 * A crc-sync that started before the SOT has no theaters or airfields, and the next mission load may be days away. An OK
 * sim.time answer says the SOT answers again, so the references are read again, one read at a time, until both are a
 * fresh OK. A bounded read, not a subscription.
 * @param {{theaters: () => object|null, airfields: () => object|null, refresh: () => Promise<void>}|undefined} references
 * @returns {() => void}
 */
function rereadWhileUnknown(references) {
  let running = false;
  return () => {
    if (!references || running || (fresh(references.theaters()) && fresh(references.airfields()))) return;
    running = true;
    Promise.resolve(references.refresh())
      .catch((err) => log.error('reference re-read failed', { error: err && err.message }))
      .finally(() => { running = false; });
  };
}

/**
 * @param {object} d
 * @param {object} d.env the injected environment
 * @param {object|null|undefined} d.sot the SOT client; undefined builds one with createSot(env)
 * @param {boolean} d.pollClock true when the clock is crc-sync's own MissionClock
 * @param {boolean} d.followSession true when the session is crc-sync's own MissionSession
 * @param {{apply: Function, theater: string|null}} d.missionClock
 * @param {{noteTheater: Function}} d.missionPicture wireMissionPicture's
 * @param {{apply: Function}} d.missionSession
 * @param {{broadcastGameTime: Function, broadcastTheater: Function}} d.wsHub
 * @param {{noteClock: () => boolean}} d.theaterContext
 * @param {{start: Function, stop: Function, references: object}} d.collections app/sot-collections.js's; started with the same client, so start()
 *   always builds the client (the soak, which injects clock and session, never calls start())
 * @returns {{start: () => void, stop: () => void, polling: () => boolean}} `polling()` is true while the sim.time poll runs
 *   (a clock to poll and a SOT to ask): the clock-source ticker stands in for it otherwise (app/tickers.js)
 */
function createSimWiring({ env, sot: sotDep, pollClock, followSession, missionClock, missionPicture, missionSession, wsHub, theaterContext, collections }) {
  let stopPoll = () => {};
  let follower = { stop() {} };
  let polling = false;
  const rereadReferences = rereadWhileUnknown(collections.references);
  // After every sim.time answer: the clients' Zulu clock, the theater message when a new mission date moved the variation,
  // and, on an OK answer, its theater into the mission picture and a new read of the references while they are unknown.
  const onSimTimeApplied = (known) => {
    wsHub.broadcastGameTime();
    if (theaterContext.noteClock()) wsHub.broadcastTheater();
    if (known && known.state === 'OK') {
      missionPicture.noteTheater(missionClock.theater);
      // Only a fresh answer says the SOT answers again; an old one is the kept answer while it is down.
      if (!known.old) rereadReferences();
    }
  };

  function start() {
    const sot = sotDep !== undefined ? sotDep : createSot(env);
    if (pollClock) {
      stopPoll = startSimTimePoll({ sot, clock: missionClock, onApplied: onSimTimeApplied });
      polling = sot !== null;
    }
    if (followSession) follower = followMission({ sot, session: missionSession });
    collections.start(sot);
  }

  function stop() {
    stopPoll();
    follower.stop();
    collections.stop();
    stopPoll = () => {};
    follower = { stop() {} };
    polling = false;
  }

  return { start, stop, polling: () => polling };
}

/**
 * The mission picture (sim/mission-picture.js) and what it does when ready: everything that belongs to the theater. A load
 * with no theater known goes to the hub as it is (theatre and ICAO null). The load's own half (clearing tracks, coverage and correlations) stays on the gRPC mission load (app/feed-handlers.js).
 * Every session roll and every mission reset re-reads the wind for the runways too: the session may roll after the picture,
 * when the SOT answers, and a reset may come later in the same session.
 * @param {object} d
 * @param {object|null} d.airfields src/airfields.js's index
 * @param {{onNewSession: Function, onMissionReset: Function}} d.missionSession
 * @param {object} d.wsHub setMissionData, broadcastGameTime, broadcastTheater
 * @param {{setMission: Function}} d.theaterContext
 * @param {object} d.facilityConfig
 * @param {() => object[]} d.currentRadars
 * @param {() => object[]} [d.hulls] the configured carrier hulls, which a `hull` radar selector names
 * @param {{loadTheater: Function}} d.terrainStore
 * @param {{reset: Function, refresh: Function}} d.airportWeather
 * @param {(picture: object) => void} d.deriveActiveRunwaysFromWind app/active-runway.js
 * @param {() => void} [d.onTheater] after the theater is set: what else shows per theater (the booking calendar)
 * @param {{refresh: () => Promise<void>}} [d.references] app/sot-collections.js's: every mission load reads the SOT's theaters
 *   and airfields again (docs/wip/DES-SSOT-P05.md §5.4); a new answer comes back through noteReference
 * @returns {{noteLoad: Function, noteTheater: Function, noteReference: Function, last: () => object|null}}
 */
function wireMissionPicture({ references = { refresh: async () => {} }, airfields, missionSession, wsHub, theaterContext, facilityConfig, currentRadars, hulls = () => [], terrainStore, airportWeather, deriveActiveRunwaysFromWind, onTheater = () => {} }) {
  const picture = createMissionPicture({
    airfields,
    // crc-sync's own data reaches the clients with no SOT theater yet (DES-SSOT rule 3); nothing theater-dependent runs.
    onLoad: (bare) => wsHub.setMissionData(bare),
    onReady: (mission) => {
      wsHub.setMissionData(mission);
      wsHub.broadcastGameTime();
      theaterContext.setMission(mission);
      wsHub.broadcastTheater();
      onTheater();
      log.info('mission init', { airports: mission.airports.length, theater: mission.theatre });
      // Which selectors found nothing in THIS theater: the only point at which that question has an answer, since a
      // selector naming an airfield the map lacks is legitimate config.
      reportUnresolvedSelectors(facilityConfig, currentRadars(), { hulls: hulls() });
      // The theater's terrain cache (docs/adr/0133): a local file the build command wrote, read here and nowhere else.
      // No file means one log line and no masking; nothing asks DCS or the web for terrain.
      terrainStore.loadTheater(mission.theatre);
      airportWeather.reset();
      airportWeather.refresh(mission);
      deriveActiveRunwaysFromWind(mission); // L1 runway status: active runway from wind (H22)
    },
  });
  const rederive = () => {
    const last = picture.last();
    if (last) deriveActiveRunwaysFromWind(last);
  };
  missionSession.onNewSession(rederive);
  // A reset can come in a session whose wind was already read (PENDING, then YES); the store forgot it, so read it again.
  // The wind answer is asynchronous, so it lands after the reset whichever listener runs first.
  missionSession.onMissionReset(rederive);
  return { ...picture, noteLoad: (missionData) => { picture.noteLoad(missionData); references.refresh(); } };
}

/**
 * What a session roll does (H36, docs/adr/0082): a new session archives the finished flights. H108 (docs/adr/0108): a real
 * mission roll-over clears the Board and the per-mission stores. The SOT decides when (onMissionReset: never for a reconnect or a
 * restart onto the same mission); the reset's own deltas go out through the normal path, and the roll-over sweep then files what
 * the reset dropped, with its flight data.
 * @param {object} d
 * @param {object} d.missionSession onNewSession, onMissionReset
 * @param {object} d.efsp the facade: `archiver`, `resetForMission`
 * @param {(sweep: object) => void} d.archive app/archive.js
 * @param {(frames: object[]) => void} d.deliver WsHub#deliverEfsp
 * @param {() => void} [d.postPlans] one run of the plan poster (app.js), right after the reset's own frames (DES-V26 §3.3)
 */
function wireSessionRolls({ missionSession, efsp, archive, deliver, postPlans = () => {} }) {
  missionSession.onNewSession((session) => archive(efsp.archiver.onMissionSessionChange(session)));
  missionSession.onMissionReset((session) => {
    const { frames, summary } = efsp.resetForMission(session);
    if (frames.length) deliver(frames);
    // DES-V26 §3.3: a plan in its window posts again at once, not on the next tick. Its failure skips neither the log nor
    // the roll-over sweep.
    try { postPlans(); } catch (err) { log.error('mission reset: plan posting failed', { error: err && err.message }); }
    log.info('mission reset: Board and per-mission state cleared', { missionSession: session.seq, sessionReason: session.reason, ...summary });
    archive(efsp.archiver.onMissionSessionChange(session));
  });
}

module.exports = { createSimWiring, wireMissionPicture, wireSessionRolls };
