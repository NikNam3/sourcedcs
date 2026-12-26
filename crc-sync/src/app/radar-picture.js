'use strict';

// The radar picture (docs/adr/0042): radars, their sweep phase, terrain masking and who may look through what all live in
// crc-sync rather than in each renderer. The chain is:
//
//   sensor-specs.json + missionData + tracks + the Centers' radar sites  ->  buildRadars()
//   PositionCoverage    which Positions grant which of those radars
//   CoverageEngine     what each of those radars is illuminating, one phase for everybody, terrain included
//   WsHub              each session gets only what its Positions can see
//
// plus what a controller is told about a contact (docs/adr/0059): what its transponder sends (SRS for players, a synthetic
// code for own/neutral AI), who it is (its flight, a tag, or its track number), and the datalink feed. Moved out of createApp.
// Who a contact is reads the flight records (STATE-MODEL-PLAN-S2 Task 14, Task 13's identity adapter) through `flightLink`:
// the flight runtime is built after this, since its track view needs the transponder model built here.

const { buildRadars, loadSensorSpecs } = require('../radars');
const { TerrainStore } = require('../terrain');
const { CoverageEngine } = require('../coverage');
const { PositionCoverage } = require('../positions/position-coverage');
const { createRadarReturns } = require('../flight-runtime/tracker/returns.js');
const { DatalinkFeed } = require('../surveillance/datalink');
const { createSurveillance } = require('../surveillance');

/**
 * @param {object} deps
 * @param {object} deps.env
 * @param {{get: () => {getMissionData: () => object|null}}} deps.hubLink the hub is built after this (it takes the picture), so the loaded
 *   mission is read through the link at call time
 * @param {object} deps.trackStore
 * @param {object} deps.efsp the kept stores: `positionStoreFor`
 * @param {object} deps.directory the facility directory (facility/directory.js)
 * @param {{get: () => object}} deps.flightLink the flight runtime (late-binding.js), read when a contact is identified
 * @param {number} deps.ownCoalition
 * @param {object} deps.collabStore
 * @param {object} deps.srsClient
 * @param {object} deps.grpcClient
 * @param {object} deps.theaterContext
 * @param {{now: () => number}} deps.wallClock
 */
function buildRadarPicture({ env, hubLink, flightLink, trackStore, efsp, directory, ownCoalition, collabStore, srsClient, grpcClient, theaterContext, wallClock }) {
  const sensorSpecs  = loadSensorSpecs(undefined, env);
  const terrainStore = new TerrainStore({ env });
  const coverageEngine = new CoverageEngine({ terrain: terrainStore });

  const sites = directory.radarSites();

  // The radar list is rebuilt per tick rather than cached: it depends on live tracks (an AWACS taking off is a new radar)
  // and the cost is a walk over the airfield list plus the tracks, which the sweep does anyway.
  function currentRadars() {
    return buildRadars({
      missionData: hubLink.get().getMissionData(),
      tracks: trackStore.getAll(),
      radarSpecs: sensorSpecs,
      sites,
    });
  }

  const positionCoverage = new PositionCoverage({
    directory,
    positionStoreFor: efsp.positionStoreFor,
    radars: currentRadars,
    ownCoalition,
  });

  const picture = {
    coverageFor: (controllerId) => {
      const result = positionCoverage.forController(controllerId);
      // Stamp each radar with the server's own sweep phase. The client draws the
      // debug beam overlay from it, and that overlay used to be decorative —
      // each renderer guessed its own phase, so the beam it drew was nowhere
      // near where the beam that actually revealed a contact was. Now they are
      // the same number.
      const now = Date.now();
      result.radars = result.radars.map(r => ({ ...r, sweepStart: coverageEngine.sweepStartFor(r.id, now) }));
      return result;
    },
    illuminated: () => coverageEngine.illuminatedNow,
    coasting: () => flightLink.get().tracker.coasting(), // the strips' tracks without a return (docs/adr/0213)
    radars: currentRadars,
  };

  // What each Facility's radars have now, for the strips' tracks (flight-runtime/tracker/, docs/adr/0213).
  const returns = createRadarReturns({ illuminated: picture.illuminated, facilityRadars: (f) => positionCoverage.facilityRadars(f), now: () => wallClock.now() });

  /** The radars somebody looks through, and those of the Facilities whose strips are tracked. */
  function sweptRadars() {
    const radars = [...positionCoverage.activeRadars(), ...flightLink.get().tracker.facilities().flatMap(f => positionCoverage.facilityRadars(f))];
    return [...new Map(radars.map(r => [r.id, r])).values()];
  }

  // The datalink feed: own participants report themselves, and what their radar is locked on (docs/adr/0059). Ticked with
  // the hub; locks polled from the mission on their own, slower, rhythm.
  const datalink = new DatalinkFeed({
    evalLua: (lua) => grpcClient.evalLua(lua), trackStore, config: sensorSpecs.datalink, ownCoalition,
  });

  const surveillance = createSurveillance({
    datalink,
    collab: collabStore,
    srs: srsClient,
    sensorSpecs,
    ownCoalition,
    // identity.js reads a track index and a flight's callsign and type, in the old stores' shape (Task 13's shim): a bound
    // ACTIVE flight's track is CORRELATED, its record answers the identity. No carrier flight (H204).
    correlationStore: {
      trackIndex: () => new Map([...flightLink.get().adapters.identity.trackedFlights()].map(([t, f]) => [t, { flightId: f, state: 'CORRELATED' }])),
    },
    flightDataStore: {
      getFlightData: (id) => {
        const fl = Object.hasOwn(flightLink.get().store.world().flights, id) ? flightLink.get().store.world().flights[id] : null;
        return fl ? { identity: { callsign: fl.callsign, aircraftType: fl.aircraft?.type ?? null } } : null;
      },
    },
    env: () => ({ weather: grpcClient.getWeather(), transitionAltFt: theaterContext.transitionAltFt() }),
  });

  return { sensorSpecs, terrainStore, coverageEngine, currentRadars, positionCoverage, picture, returns, sweptRadars, datalink, surveillance };
}

module.exports = { buildRadarPicture };
