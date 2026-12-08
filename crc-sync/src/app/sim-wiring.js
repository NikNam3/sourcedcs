'use strict';

// Ties the SOT's sim answers to crc-sync (docs/adr/0167, docs/wip/DES-SSOT.md): `sim.time` into the mission clock
// (sim/sim-time-poll.js) and its theater into the mission picture (sim/mission-picture.js), `sim.mission` into the
// mission session (sim/mission-follower.js), and the collections' followers (app/sot-collections.js). One SOT client for
// all, built on start() from the injected env (src/sot.js).
// An injected clock (the soak's) is not polled, and an injected session (the soak's) is not followed: the soak names its
// own time and mission. wireMissionPicture is what a ready picture does; what a mission reset does is app/archive.js's.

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
 * @param {object} d
 * @param {object|null} d.airfields src/airfields.js's index
 * @param {object} d.wsHub setMissionData, broadcastGameTime, broadcastTheater
 * @param {{setMission: Function}} d.theaterContext
 * @param {object} d.facilityConfig
 * @param {() => object[]} d.currentRadars
 * @param {{loadTheater: Function}} d.terrainStore
 * @param {{reset: Function, refresh: Function}} d.airportWeather
 * @param {() => void} [d.onTheater] after the theater is set: what else shows per theater (the booking calendar)
 * @param {{refresh: () => Promise<void>}} [d.references] app/sot-collections.js's: every mission load reads the SOT's theaters
 *   and airfields again (docs/wip/DES-SSOT-P05.md §5.4); a new answer comes back through noteReference
 * @returns {{noteLoad: Function, noteTheater: Function, noteReference: Function, last: () => object|null}}
 */
function wireMissionPicture({ references = { refresh: async () => {} }, airfields, wsHub, theaterContext, facilityConfig, currentRadars, terrainStore, airportWeather, onTheater = () => {} }) {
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
      reportUnresolvedSelectors(facilityConfig, currentRadars(), { hulls: [] }); // no carrier Facility (H204)
      // The theater's terrain cache (docs/adr/0133): a local file the build command wrote, read here and nowhere else.
      // No file means one log line and no masking; nothing asks DCS or the web for terrain.
      terrainStore.loadTheater(mission.theatre);
      airportWeather.reset();
      airportWeather.refresh(mission);
      // The wind-derived active runway (H22) was the runway-status store's: gone until stage 4 (1A).
    },
  });
  return { ...picture, noteLoad: (missionData) => { picture.noteLoad(missionData); references.refresh(); } };
}

module.exports = { createSimWiring, wireMissionPicture };
