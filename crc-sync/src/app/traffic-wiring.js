'use strict';

// The overflights (docs/adr/0194), put together for createApp: the aircraft (src/traffic/fleet.js), the automatic Center
// (src/automation/) and the new flights (src/traffic/spawner.js). They meet only in the flight store and the track store,
// each on a ticker of its own, so their order does not matter. With `dcsGroups` set, DCS flies the aircraft inside its map
// (docs/adr/0197): its reports of them come here (takesUnit, unitGone), not into the track store. On the ground of a field with a network of
// taxiways they are moved on our word while the DCS side answers (src/ground/, docs/adr/0221), and take off from there.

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

const { createGroundHook } = require('../ground/hook.js');
const { createMover } = require('../ground/mover.js');
const { createTaxiing } = require('../traffic/taxiing.js');
const { createParkingCheck } = require('../traffic/parking-check.js');
const { createDeparture } = require('../traffic/departure.js');
const { createDeparturesSpawner } = require('../traffic/departures-spawner.js');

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
 * @param {{ evalHook(lua), linkState }} d.grpcClient @param {object} d.dcsOrders the queue of orders to DCS (src/dcs-orders.js)
 * @param {() => object|null} d.weather the mission's (sim/weather-follower.js) @param {() => object|null} d.missionData the mission's airfields
 * @param {(altM) => number|null} d.pressureAltFt the altimeter, as the flight runtime has it
 * @param {(lat, lon) => number|null} [d.groundFt] the ground's height, null where it is not known
 * @param {{ send }|null} [d.sot] the SOT client: a departure's plan is filed there
 * @param {{ now() }} d.missionClock @param {{ now() }} d.wallClock
 * @param {number} d.signOnGraceMs
 * @param {() => number} [d.random]
 * @param {{ info, warn, error }} d.log
 * @returns {{ tickers: object[], whoWorks: Function, makeFlight: Function, takesUnit(unit): boolean, unitGone(unitId): boolean, missionLoaded(): void,
 *   stop(): void }} `takesUnit` and `unitGone`: whether the unit is one of the traffic's
 */
function createTrafficWiring({ env, flight, trackStore, airspaces, publishedPoints, procedureOf, theaterContext, pressureAltFt, groundFt, grpcClient, dcsOrders, weather, missionData, sot = null, missionClock,
  wallClock, signOnGraceMs, random = Math.random, log }) {
  const { store, commands, lookupsFor, directory, planLink, staffing } = flight;
  const { areas, cover } = lookupsFor;
  const { networks } = flight;
  const startedWall = wallClock.now();
  const whoWorks = createWhoWorks({ staffed: staffing.staffed, coverOf: cover.coverOf, roleOf: directory.roleOf,
    startGraceOver: () => graceOver(wallClock.now(), startedWall, signOnGraceMs) });
  const settings = loadTrafficSettings({ env, facilityIds: directory.facilityIds(), fieldIds: directory.fieldIds() });
  const approachOfType = new Map([...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes].map(t => [t.dcsType, t.approach ?? null]));
  const startOfType = new Map([...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes].map(t => [t.type, t.approach?.start ?? null]));
  const limitsOfType = new Map([...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes].map(t => [t.dcsType, t.limits]));
  const everyType = [...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes];
  const sizeOfType = new Map(everyType.map(t => [t.dcsType, t.size ?? null]));
  const fighters = new Set(everyType.filter(t => t.lastChance).map(t => t.dcsType));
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
    : createDcsAircraft({ prefix: settings.dcsGroups, orders: dcsOrders, linkUp, wallClock });
  const dcs = dcsAircraft && createDcsPilot({ dcs: dcsAircraft, linkUp, geometry, wallClock, log });
  const runway = createRunwayWatch({ directory, trackStore, missionData, convergenceAt: geometry.convergenceAt, config: loadAlertingConfig().runwaySafety });
  const ends = createLandingEnds(directory);
  const hook = dcs && createGroundHook({ evalHook: (lua) => grpcClient.evalHook(lua), linkUp, wallClock, log });
  if (settings.dcsGroups) flight.deckLights.useEval((lua) => grpcClient.evalHook(lua)); // her deck lights (docs/adr/0236)
  if (hook) flight.decks.useHook(hook); // it also rolls the cold jets on a ship (docs/adr/0229)
  if (hook) flight.tankers.useHook(hook); // and lets the tanker taxi to its catapult (docs/adr/0234)
  if (hook) flight.dcsCase.useHook(hook); // and says which Case DCS's pilots fly (docs/adr/0225)
  const taxiing = hook && createTaxiing({ networks, hook, parking: createParkingCheck({ networks, dcs: dcsAircraft, runwayAt: geometry.runwayAt, wallClock, log }), mover: createMover({ networks, hook, wallClock, log }), dcs: dcsAircraft, runway, directory, whoWorks,
    world: () => store.world(), spotsAt: (field) => fleet.spotsAt(field), sizeOf: (dcsType) => sizeOfType.get(dcsType) ?? null, isFighter: (dcsType) => fighters.has(dcsType), takeoffEnds: createLandingEnds(directory), wallClock, log });
  const arrival = dcs && createArrival({ geometry, runway, dcs, ends, taxiing, log });
  const departure = taxiing && createDeparture({ taxiing, runway, dcs });
  const fleet = createFleet({ store, trackStore, file: createFleetFile({ env, log }), clock: missionClock, geometry, dcs, arrival, departure, taxiing, log });
  const automation = createAutomation({ whoWorks, commands, lookupsFor, store, pointOf: geometry.pointOf, areas, directory, groundFt, points: publishedPoints.all,
    startOf: (type) => startOfType.get(type) ?? null, filedOf: planLink.filedOf, lostS: fleet.lostS, clock: missionClock, log });
  const makeFlight = createFlightMaker({ commands, fleet, hasField: (field) => directory.fieldIds().includes(field), canLand: (aircraft) => geometry.speedsOf(aircraft) !== null, log });
  const newFlight = createNewFlight({ store, trackStore, whoWorks, hasOpenPlan: planLink.hasOpenPlan, geometry });
  const drawn = { settings, store, lookupsFor, directory, makeFlight, newFlight, points: publishedPoints.all, geometry, clock: missionClock, random, log };
  const spawner = createSpawner({ ...drawn, whoWorks });
  const arrivals = arrival && createArrivalsSpawner({ ...drawn, fleet, refusedEnds: ends.refused });
  const departures = departure && createDeparturesSpawner({ ...drawn, fleet, planLink, sot, taxiing, runway, wallClock,
    spotAt: (field, id) => { const { lat, lon } = networks.of(field).spots.find(s => s.id === id); return { lat, lon }; } });
  return {
    whoWorks,
    makeFlight,
    tickers: [
      { name: 'traffic-fleet', periodMs: TICK_MS, tick: () => fleet.tick() },
      { name: 'automation', periodMs: TICK_MS, tick: () => automation.tick() },
      { name: 'traffic-new', periodMs: TICK_MS, tick: () => spawner.tick() },
      ...(arrivals ? [{ name: 'traffic-arrivals', periodMs: TICK_MS, tick: () => arrivals.tick() }] : []),
      ...(departures ? [{ name: 'traffic-departures', periodMs: TICK_MS, tick: () => departures.tick() }, { name: 'ground-hook', periodMs: TICK_MS, tick: () => { hook.tick(); } }] : []),
    ],
    takesUnit: (unit) => dcsAircraft?.takes(unit) ?? false,
    unitGone: (unitId) => dcsAircraft?.gone(unitId) ?? false,
    missionLoaded: () => { ends.clear(); dcs?.missionLoaded(); taxiing?.missionLoaded(); },
    stop: () => fleet.stop(),
  };
}

module.exports = { createTrafficWiring };
