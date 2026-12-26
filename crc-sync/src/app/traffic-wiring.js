'use strict';

// The overflights (docs/adr/0194), put together for createApp: the aircraft (src/traffic/fleet.js), the automatic Center
// (src/automation/) and the new flights (src/traffic/spawner.js). They meet only in the flight store and the track store,
// each on a ticker of its own, so their order does not matter. With `dcsGroups` set, DCS flies the aircraft inside its map
// (docs/adr/0197): its reports of them come here (takesUnit, unitGone), not into the track store.

const { createWhoWorks } = require('../flight-runtime/who-works.js');
const { graceOver } = require('../flight-runtime/store/release-revert.js');
const { fixAt } = require('../flight-runtime/track-geometry.js');
const { createAutomation } = require('../automation/index.js');
const { loadTrafficSettings } = require('../traffic/settings.js');
const { createFleetFile } = require('../traffic/fleet-file.js');
const { createFleet } = require('../traffic/fleet.js');
const { insideCentersOf } = require('../traffic/edge.js');
const { insideMapNm } = require('../traffic/map-edge.js');
const { createDcsAircraft } = require('../traffic/dcs-aircraft.js');
const { createDcsPilot } = require('../traffic/dcs-pilot.js');
const { altMFor } = require('../traffic/as-track.js');
const { windAt } = require('../wind.js');
const { createFlightMaker } = require('../traffic/make-flight.js');
const { createArrival } = require('../traffic/arrival.js');
const { createLandingEnds } = require('../traffic/landing-ends.js');
const { createRunwayWatch } = require('../traffic/runway-watch.js');
const { loadAlertingConfig } = require('../alerting-config');
const { createNewFlight } = require('../traffic/new-flight.js');
const { createSpawner } = require('../traffic/spawner.js');
const { createArrivalsSpawner } = require('../traffic/arrivals-spawner.js');

const TICK_MS = 1000;
const M_PER_FT = 0.3048;

/**
 * @param {object} d
 * @param {object} d.env
 * @param {object} d.flight the flight runtime (flight-runtime/index.js)
 * @param {object} d.trackStore src/tracks.js
 * @param {{ state() }} d.airspaces the one airspace reader (src/airspace/areas.js)
 * @param {{ all() }} d.publishedPoints points/published-points.js
 * @param {(type, end) => object|null} d.procedureOf the published approaches (src/approaches/approaches.js)
 * @param {{ variationAt, convergenceAt, entry }} d.theaterContext
 * @param {{ evalLua(lua), linkState }} d.grpcClient @param {() => object|null} d.weather the mission's (sim/weather-follower.js)
 * @param {() => object|null} d.missionData the mission's airfields
 * @param {(altM) => number|null} d.pressureAltFt the altimeter, as the flight runtime has it
 * @param {(lat, lon) => number|null} [d.groundFt] the ground's height, null where it is not known
 * @param {{ now() }} d.missionClock @param {{ now() }} d.wallClock
 * @param {number} d.signOnGraceMs
 * @param {() => number} [d.random]
 * @param {{ info, warn, error }} d.log
 * @returns {{ tickers: object[], whoWorks: Function, makeFlight: Function, takesUnit(unit): boolean, unitGone(unitId): boolean, missionLoaded(): void,
 *   stop(): void }} `takesUnit` and `unitGone`: whether the unit is one of the traffic's
 */
function createTrafficWiring({ env, flight, trackStore, airspaces, publishedPoints, procedureOf, theaterContext, pressureAltFt, groundFt, grpcClient, weather, missionData, missionClock,
  wallClock, signOnGraceMs, random = Math.random, log }) {
  const { store, commands, lookupsFor, directory, planLink, staffing } = flight;
  const { areas, cover } = lookupsFor;
  const startedWall = wallClock.now();
  const whoWorks = createWhoWorks({ staffed: staffing.staffed, coverOf: cover.coverOf, roleOf: directory.roleOf,
    startGraceOver: () => graceOver(wallClock.now(), startedWall, signOnGraceMs) });
  const settings = loadTrafficSettings({ env, facilityIds: directory.facilityIds(), fieldIds: directory.fieldIds() });
  const approachOfType = new Map([...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes].map(t => [t.dcsType, t.approach ?? null]));
  const startOfType = new Map([...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes].map(t => [t.type, t.approach?.start ?? null]));
  const limitsOfType = new Map([...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes].map(t => [t.dcsType, t.limits]));
  const geometry = {
    ready: () => flight.pointIndex() !== null && airspaces.state() !== 'NONE' && pressureAltFt(0) !== null,
    pointOf: (name) => fixAt(flight.pointIndex(), name),
    magVarAt: (lat, lon) => theaterContext.variationAt(lat, lon),
    convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon),
    pressureAltFt,
    altMFor: (levelFt) => altMFor(levelFt, pressureAltFt),
    windOver: (levelFt) => windAt(weather(), levelFt * M_PER_FT),
    insideCenters: insideCentersOf(areas),
    procedureOf,
    isTowerHuman: (end) => whoWorks(directory.runwayOwner(directory.fieldOf(end))) === 'HUMAN',
    runwayAt: (field) => directory.endGeometry(directory.endsOfField(field)[0]).threshold,
    speedsOf: (ac) => approachOfType.get(ac.dcsType) ?? null,
    limitsOf: (ac) => limitsOfType.get(ac.dcsType) ?? null,
    groundFt,
    insideMapNm: (place) => insideMapNm(theaterContext.entry(), place),
  };
  const linkUp = () => grpcClient.linkState === 'connected';
  const dcsAircraft = settings.dcsGroups === null ? null
    : createDcsAircraft({ prefix: settings.dcsGroups, evalLua: (lua) => grpcClient.evalLua(lua), linkUp, wallClock, log });
  const dcs = dcsAircraft && createDcsPilot({ dcs: dcsAircraft, linkUp, geometry, wallClock, log });
  const runway = createRunwayWatch({ directory, trackStore, missionData, convergenceAt: geometry.convergenceAt, config: loadAlertingConfig().runwaySafety });
  const ends = createLandingEnds(directory);
  const arrival = dcs && createArrival({ geometry, runway, dcs, ends });
  const fleet = createFleet({ store, trackStore, file: createFleetFile({ env, log }), clock: missionClock, geometry, dcs, arrival, log });
  const automation = createAutomation({ whoWorks, commands, lookupsFor, store, pointOf: geometry.pointOf, areas, directory, groundFt,
    startOf: (type) => startOfType.get(type) ?? null, lostS: fleet.lostS, clock: missionClock, log });
  const makeFlight = createFlightMaker({ commands, fleet, hasField: (field) => directory.fieldIds().includes(field), canLand: (aircraft) => geometry.speedsOf(aircraft) !== null, log });
  const newFlight = createNewFlight({ store, trackStore, whoWorks, hasOpenPlan: planLink.hasOpenPlan, geometry });
  const drawn = { settings, store, lookupsFor, directory, makeFlight, newFlight, points: publishedPoints.all, geometry, clock: missionClock, random, log };
  const spawner = createSpawner({ ...drawn, whoWorks });
  const arrivals = arrival && createArrivalsSpawner({ ...drawn, fleet, refusedEnds: ends.refused });
  return {
    whoWorks,
    makeFlight,
    tickers: [
      { name: 'traffic-fleet', periodMs: TICK_MS, tick: () => fleet.tick() },
      { name: 'automation', periodMs: TICK_MS, tick: () => automation.tick() },
      { name: 'traffic-new', periodMs: TICK_MS, tick: () => spawner.tick() },
      ...(arrivals ? [{ name: 'traffic-arrivals', periodMs: TICK_MS, tick: () => arrivals.tick() }] : []),
    ],
    takesUnit: (unit) => dcsAircraft?.takes(unit) ?? false,
    unitGone: (unitId) => dcsAircraft?.gone(unitId) ?? false,
    missionLoaded: () => { ends.clear(); dcs?.missionLoaded(); },
    stop: () => fleet.stop(),
  };
}

module.exports = { createTrafficWiring };
