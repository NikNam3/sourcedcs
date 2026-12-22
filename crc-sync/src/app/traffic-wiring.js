'use strict';

// The overflights (docs/adr/0194), put together for createApp: the aircraft (src/traffic/fleet.js), the automatic Center
// (src/automation/) and the new flights (src/traffic/spawner.js). They meet only in the flight store and the track store,
// each on a ticker of its own, so their order does not matter.

const { createWhoWorks } = require('../flight-runtime/who-works.js');
const { graceOver } = require('../flight-runtime/store/release-revert.js');
const { fixAt } = require('../flight-runtime/track-geometry.js');
const { createAutomation } = require('../automation/index.js');
const { loadTrafficSettings } = require('../traffic/settings.js');
const { createFleetFile } = require('../traffic/fleet-file.js');
const { createFleet } = require('../traffic/fleet.js');
const { insideCentersOf } = require('../traffic/edge.js');
const { createSpawner } = require('../traffic/spawner.js');

const TICK_MS = 1000;

/**
 * @param {object} d
 * @param {object} d.env
 * @param {object} d.flight the flight runtime (flight-runtime/index.js)
 * @param {object} d.trackStore src/tracks.js
 * @param {{ state() }} d.airspaces the one airspace reader (src/airspace/areas.js)
 * @param {{ all() }} d.publishedPoints points/published-points.js
 * @param {{ variationAt, convergenceAt }} d.theaterContext
 * @param {(altM) => number|null} d.pressureAltFt the altimeter, as the flight runtime has it
 * @param {{ now() }} d.missionClock @param {{ now() }} d.wallClock
 * @param {number} d.signOnGraceMs
 * @param {() => number} [d.random]
 * @param {{ warn, error }} d.log
 * @returns {{ tickers: object[], whoWorks: Function, stop(): void }}
 */
function createTrafficWiring({ env, flight, trackStore, airspaces, publishedPoints, theaterContext, pressureAltFt, missionClock, wallClock,
  signOnGraceMs, random = Math.random, log }) {
  const { store, commands, lookupsFor, directory, planLink, staffing } = flight;
  const { areas, cover } = lookupsFor;
  const startedWall = wallClock.now();
  const whoWorks = createWhoWorks({ staffed: staffing.staffed, coverOf: cover.coverOf, roleOf: directory.roleOf,
    startGraceOver: () => graceOver(wallClock.now(), startedWall, signOnGraceMs) });
  const geometry = {
    ready: () => flight.pointIndex() !== null && airspaces.state() !== 'NONE' && pressureAltFt(0) !== null,
    pointOf: (name) => fixAt(flight.pointIndex(), name),
    magVarAt: (lat, lon) => theaterContext.variationAt(lat, lon),
    convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon),
    pressureAltFt,
    insideCenters: insideCentersOf(areas),
  };
  const fleet = createFleet({ store, trackStore, file: createFleetFile({ env, log }), clock: missionClock, geometry, log });
  const automation = createAutomation({ whoWorks, commands, lookupsFor, store, pointOf: geometry.pointOf, areas, clock: missionClock, log });
  const spawner = createSpawner({ settings: loadTrafficSettings({ env, facilityIds: directory.facilityIds() }), commands, store, lookupsFor,
    fleet, trackStore, whoWorks, hasOpenPlan: planLink.hasOpenPlan, points: publishedPoints.all, geometry, clock: missionClock, random, log });
  return {
    whoWorks,
    tickers: [
      { name: 'traffic-fleet', periodMs: TICK_MS, tick: () => fleet.tick() },
      { name: 'automation', periodMs: TICK_MS, tick: () => automation.tick() },
      { name: 'traffic-new', periodMs: TICK_MS, tick: () => spawner.tick() },
    ],
    stop: () => fleet.stop(),
  };
}

module.exports = { createTrafficWiring };
