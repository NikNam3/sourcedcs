'use strict';

// The weather and the automatic ATIS, composed (V26-PLAN-4A, docs/adr/0188, 0189): the SOT's sim.weather for this mission
// (sim/weather-follower.js, started with the other SOT followers), every mission airport's observation
// (sim/field-observations.js) and the official one the ATIS says (atis/official-observations.js), the ATIS frequency
// records (atis/frequencies.js), the runway in use from the wind once a mission (flight-runtime/runway-from-wind.js) and
// the ATIS loop with its transmitter (atis/loop.js, atis/transmitter.js), which speaks through the piper container
// (atis/speech.js) on SRS connections of its own; without CRCSYNC_PIPER_URL nothing is transmitted.
// One ticker, `atis`, runs the wind pick, then the loop, then sends the airport-state message when it says something new.
// A `state/apt-config.json` left from the client's ATIS (the old APRT runway, letter and manual weather) is not read: it
// is warned about once at start, never refused (nothing in it is needed).

const fs = require('fs');
const path = require('path');
const { dirs } = require('../state-paths');
const { createWeatherFollower } = require('../sim/weather-follower');
const { createFieldObservations } = require('../sim/field-observations');
const { createAtisFrequencies } = require('../atis/frequencies');
const { createTransmitter } = require('../atis/transmitter');
const { createAtisSpeech } = require('../atis/speech');
const { createPiper, piperUrlOf } = require('../speech/piper');
const SrsClient = require('../srs-client');
const { createRelaySrsClient, srsCoalitionOf } = require('../radio/relay-srs-client');
const { createOfficialObservations } = require('../atis/official-observations');
const { createAtisLoop } = require('../atis/loop');
const { unobservedReason } = require('../atis/on-air');
const { createRunwayFromWind } = require('../flight-runtime/runway-from-wind');

const OLD_APT_CONFIG = 'apt-config.json';
const ATIS_TICK_MS = 1000;

/** atis/transmitter.js, or without a text to speech one that says so once and sends nothing. */
function buildTransmitter({ env, ownCoalition, wallClock, log }) {
  const url = piperUrlOf(env);
  if (url === null) {
    let isSaid = false;
    return { stop() {}, stopAll() {}, keep() { if (!isSaid) log.warn('no CRCSYNC_PIPER_URL: the ATIS is not transmitted'); isSaid = true; } };
  }
  const srs = { ...SrsClient.endpointOf(env), coalition: srsCoalitionOf(ownCoalition) };
  return createTransmitter({ speech: createAtisSpeech({ piper: createPiper({ url, log }) }), wallClock, log,
    createConnection: (o) => createRelaySrsClient({ ...srs, ...o }) });
}

/**
 * @param {object} d
 * @param {NodeJS.ProcessEnv} d.env
 * @param {{ missionId(): string|null }} d.missionSession
 * @param {{ store: object }} d.flight the flight runtime
 * @param {object} d.directory the facility directory
 * @param {object|null} d.serviceFrequencies efsp/service-frequencies.js
 * @param {{ trueToMagnetic(trueDeg, lat, lon): number|null }} d.theaterContext
 * @param {{ get(): object }} d.hubLink the hub (late-binding.js): getMissionData, noteAirportState
 * @param {{ now(): number }} d.missionClock; d.wallClock
 * @param {number} d.ownCoalition
 * @param {{ warn, info }} d.log
 */
function buildAtis(d) {
  const { env, flight, directory, hubLink, wallClock, log } = d;
  const note = () => hubLink.get().noteAirportState();
  const weather = createWeatherFollower({ missionId: () => d.missionSession.missionId(), onAnswer: note });
  const observations = createFieldObservations({
    weather: () => weather.weather(),
    airports: () => hubLink.get().getMissionData()?.airports ?? [],
    magneticAt: (trueDeg, lat, lon) => d.theaterContext.trueToMagnetic(trueDeg, lat, lon),
    wallClock,
    missionClock: d.missionClock,
  });
  const official = createOfficialObservations({
    observations, directory, missionId: () => d.missionSession.missionId(), clock: d.missionClock,
  });
  const frequencies = createAtisFrequencies({ serviceFrequencies: d.serviceFrequencies, onChange: note });
  const windOf = (field) => {
    const o = observations.of(field);
    return o ? { fromDegTrue: o.wind.fromTrue, speedKt: o.wind.speedKt } : null;
  };
  const runwayFromWind = createRunwayFromWind({ store: flight.store, directory, windOf, log });
  const transmitter = buildTransmitter(d);
  const loop = createAtisLoop({
    directory, store: flight.store, frequencies, observations, official, weatherReason: () => weather.reason(),
    transmitter, clock: d.missionClock, wallClock, log,
  });

  const leftover = path.join(dirs(env).stateDir, OLD_APT_CONFIG);
  if (fs.existsSync(leftover)) log.warn(`${leftover} is no longer read: the ATIS is crc-sync's own (docs/adr/0189); delete it`);

  return {
    weather,
    frequencies,
    airportOf: (field) => observations.airportOf(field),
    /** The field's official observation, the one the ATIS says, or null while none can be reported (reports-wiring.js). */
    officialOf: (field) => (unobservedReason({ observation: observations.of(field), weatherReason: weather.reason(),
      hasMissionTime: d.missionClock.source !== 'WALL' }) === null ? official.of(field) : null),
    offReasons: () => loop.view(),
    /** The field's observation (sim/field-weather.js), or null: the PAR's wind (app/par-wiring.js). */
    observationOf: (field) => observations.of(field),
    /** The weather at any place `{ lat, lon, elevM }`: a ship's. */
    observationAt: (place) => observations.at(place),
    airportState: () => ({ observations: observations.all(), weather: weather.reason(), atisOff: loop.view() }),
    ticker: { name: 'atis', periodMs: ATIS_TICK_MS, tick: () => { runwayFromWind.run(); loop.tick(); note(); } },
    /** Closes the SRS connections. */
    stop: () => transmitter.stopAll(),
  };
}

module.exports = { buildAtis, ATIS_TICK_MS };
