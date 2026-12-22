'use strict';

// The weather and the automatic ATIS, composed (V26-PLAN-4A, docs/adr/0188, 0189): the SOT's sim.weather for this mission
// (sim/weather-follower.js, started with the other SOT followers), every mission airport's observation
// (sim/field-observations.js) and the official one the ATIS says (atis/official-observations.js), the ATIS frequency
// records (atis/frequencies.js), the runway in use from the wind once a mission (flight-runtime/runway-from-wind.js) and
// the ATIS loop with its transmitter (atis/loop.js, atis/transmitter.js).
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
const { createOfficialObservations } = require('../atis/official-observations');
const { createAtisLoop } = require('../atis/loop');
const { unobservedReason } = require('../atis/on-air');
const { createRunwayFromWind } = require('../flight-runtime/runway-from-wind');

const OLD_APT_CONFIG = 'apt-config.json';
const ATIS_TICK_MS = 1000;

/**
 * @param {object} d
 * @param {NodeJS.ProcessEnv} d.env
 * @param {{ transmitAtis: Function }} d.grpcClient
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
  const loop = createAtisLoop({
    directory, store: flight.store, frequencies, observations, official, weatherReason: () => weather.reason(),
    transmitter: createTransmitter({ grpcClient: d.grpcClient, coalition: d.ownCoalition, wallClock, log }),
    clock: d.missionClock, wallClock, log,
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
    airportState: () => ({ observations: observations.all(), weather: weather.reason(), atisOff: loop.view() }),
    ticker: { name: 'atis', periodMs: ATIS_TICK_MS, tick: () => { runwayFromWind.run(); loop.tick(); note(); } },
  };
}

module.exports = { buildAtis, ATIS_TICK_MS };
