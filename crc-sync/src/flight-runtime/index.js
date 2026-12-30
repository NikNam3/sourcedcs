'use strict';

// The flight runtime, composed (STATE-MODEL-PLAN-S2 Task 14): the one flight store around stage 1's machines and every
// impure part that feeds it, built once by createApp.
//   trackView   the radar track as the machines read it (track-view.js, Task 8)
//   lookups     every question the machines ask of the world outside it (lookups.js, Task 8)
//   store       the flight world, its history and its file (store/flight-store.js, Task 9)
//   tracker     where each strip's track is by the radars' returns, coasting without them (tracker/, docs/adr/0213)
//   feed        track bindings, track events and the 1 Hz recheck (world-feed/ticker.js, Task 10)
//   ships       what DCS shows of the ships and the jets at them (ships/index.js, docs/adr/0223): the lookups shipMotion,
//               shipPosition and coastNm, and the world inputs of a deck
//   shipPicture how a ship is this second, for her panels (ships/picture.js, docs/adr/0226)
//   decks       the cold jets on the ships' decks in DCS (ships/deck/index.js, docs/adr/0227) and who stands there (units.js)
//   tankers     the recovery tankers crc-sync flies (ships/tanker/index.js, docs/adr/0225): the lookup minutesToDeck
//   planLink    filed plans into flight records, plan status back to the SOT (plans/plan-link.js, Task 11), routed
//               by plans/routing.js with the airspace owner over a field and the ship test (ADR 0191)
//   commands    the one way to type on a strip (commands.js): the wire's, the automatic controller's, the traffic's
//   wire        the flight-* messages, their acks and deltas (wire/index.js, Task 12)
//   adapters    what the old consumers read of the records: identity and the conflict alert (adapters/, Task 13)
//   networks    the fields' taxiways the simulated aircraft are moved on (ground/network.js, docs/adr/0221)
//   pointIndex  what a name on a route means (points/current-index.js); the map's published points come from it too
//   tickers     ships (before the feed, which opens a window by what she does), flight-recheck (the feed, then the wire's 1 Hz check), ship-aircraft (world-feed/ship-aircraft.js, ADR 0220),
//               own-sectors (own-sectors.js) and flight-plans (the
//               plan link)
// The late parts are bound here and nowhere else: the plan link's readers into the lookups (P4), the store's code
// allocator restored by the kept stores first (Q35; efsp/index.js), the wire's world feed (Q37).

const { createTrackView } = require('./track-view.js');
const { createLookups } = require('./lookups.js');
const { createStaffing } = require('./staffing.js');
const { createFlightStore } = require('./store/flight-store.js');
const { createTracker } = require('./tracker/index.js');
const { createWhoseRadars } = require('./tracker/whose-radars.js');
const { loadTrackerSettings } = require('./tracker/settings.js');
const { noRadars } = require('./tracker/returns.js');
const { createWorldFeed, TICK_MS } = require('./world-feed/ticker.js');
const { createShips } = require('./ships/index.js');
const { createNoseNumbers } = require('./ships/nose-numbers.js');
const { createSteering } = require('./ships/steering/index.js');
const { createCameBack } = require('./ships/came-back.js');
const { createShipPicture } = require('./ships/picture.js');
const { createDcsCase } = require('./ships/dcs-case.js');
const { createDeckLights } = require('./ships/deck-lights.js');
const { deckAir } = require('../ship/measured/deck-air.js');
const { createTankers } = require('./ships/tanker/index.js');
const { createRescue } = require('./ships/rescue/index.js');
const { createDecks } = require('./ships/deck/index.js');
const { createLeftStanding } = require('./ships/deck/left-standing.js');
const { createDeckUnits } = require('./ships/deck/units.js');
const { createThinker } = require('./ships/deck/thinker.js');
const { createShipAircraftFeed } = require('./world-feed/ship-aircraft.js');
const { createPlanRouting } = require('./plans/routing.js');
const { createFieldOwner, missionFieldAt } = require('./plans/field-owner.js');
const { createShipTest } = require('./plans/ship-departure.js');
const { createPlanLink } = require('./plans/plan-link.js');
const { createOwnSectors } = require('./own-sectors.js');
const { graceOver } = require('./store/release-revert.js');
const { createCommands } = require('./commands.js');
const { createFlightWire } = require('./wire/index.js');
const { createProbeView } = require('./probe-view.js');
const { createAheadView } = require('./ahead-view.js');
const { createWays } = require('./lists/ways.js');
const { createListRows } = require('./lists/list-rows.js');
const { loadAlertingConfig } = require('../alerting-config');
const { identityFeed } = require('./adapters/identity.js');
const { trackControlOf, flightControlOf, alertsAsTracked } = require('./adapters/track-control.js');
const { loadNetworks } = require('../ground/network.js');
const { isWay } = require('../ground/route.js');
const { localM } = require('./nav.js');
const { createPointIndex } = require('../points/current-index.js');
const { loadHintsConfig, CONFIG_NAME } = require('../surveillance/hints-config');
const { readPath, dirs } = require('../state-paths');
const fs = require('fs');
const path = require('path');

/** Whether there is a way over the taxiways of `route` from where the aircraft is to its runway or its parking place; true at a field without a network. */
const canTaxiOver = (networks) => (aircraft, { route, holdShort, stand = null }) => {
  const net = aircraft?.taxisAt ? networks.of(aircraft.taxisAt) : null;
  if (net === null) return true;
  const end = holdShort?.at(-1) ?? null;
  const told = stand && net.spots.find(s => s.name === stand);
  const to = told ? { spot: told.id } : (aircraft.taxisTo ?? null) !== null ? { spot: aircraft.taxisTo } : end !== null ? { runwayEnd: end } : null;
  return isWay(net, { ...localM(net.origin, aircraft), hdg: null }, route, to);
};

const SHIP = 4; // a track's DCS group category (grpc-client.js)

/** config/naval-types.json, or null (logged): the ship test then knows hull numbers and the mission's ships only. */
function navalTypesOf(env, log) {
  const file = path.join(dirs(env).configDir, 'naval-types.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    log.warn('naval types not read: a plan from a ship is known by its hull number or mission unit only', { file, error: e.message });
    return null;
  }
}

const NO_UNITS = Object.freeze({ here: [], left: [] });
const NO_DCS = Object.freeze({ canAsk: () => false, ask: () => false }); // the queue of orders to DCS where there is none

/** Plan routing (plans/routing.js) with the field owner over the mission and the airspace reader, and the ship test. */
function planRoutingOf({ env, directory, airspaces, trackStore, missionData, log }) {
  const fieldOwner = createFieldOwner({
    fieldAt: (icao) => missionFieldAt(missionData(), icao),
    jurisdictionAt: (point) => airspaces.jurisdictionAt(point),
    ready: () => !!missionData() && airspaces.state() !== 'NONE',
    isPosition: directory.isPosition,
    stamp: () => [missionData(), airspaces.version()],
  });
  const fromShip = createShipTest({ navalTypes: navalTypesOf(env, log),
    missionShips: () => trackStore.getAll().filter(t => t.category === SHIP).map(t => t.name).filter(Boolean) });
  return createPlanRouting(directory, { fieldOwner, fromShip, log });
}

/**
 * @param {object} d
 * @param {NodeJS.ProcessEnv} d.env
 * @param {object} d.directory the facility directory (src/facility/load.js)
 * @param {object} d.kept the kept EFSP stores (src/efsp/index.js): positionStores, codeAllocator
 * @param {object} d.airspaces the one airspace reader (src/airspace/areas.js)
 * @param {object} d.publishedPoints the SOT's published points (points/published-points.js)
 * @param {object} d.trackStore src/tracks.js
 * @param {{ now(), of(facilityIds) }} [d.radar] what each Facility's radars have now (tracker/returns.js); without one every
 *   strip follows its aircraft
 * @param {{ transponderOf(track) }} d.transponders the transponder model (surveillance/transponder.js)
 * @param {(lat, lon) => number|null} d.convergenceAt the theater's grid convergence (theater-context.js)
 * @param {(trueDeg, lat, lon) => number|null} [d.toMagnetic] a bearing there, magnetic (theater-context.js); none: unknown
 * @param {(altM) => number|null} d.pressureAltFt what the altimeter reads at a true altitude (altimetry.js; Mode C)
 * @param {{ grid }|null} [d.terrainStore] src/terrain.js: the coast near a ship; none: no distance to it is known
 * @param {() => object|null} [d.weather] sim.weather's value, for the wind over a ship's deck; none: unknown
 * @param {(place) => object|null} [d.observationAt] the weather at a place (sim/field-observations.js)
 * @param {() => object|null} d.missionData the loaded mission (the hub's)
 * @param {{ canAsk, ask }} [d.dcsOrders] the queue of orders to DCS (src/dcs-orders.js); none: nothing is ordered
 * @param {{ now() }} d.clock the mission clock (ADR 0079); d.wallClock wall time
 * @param {number} d.signOnGraceMs the H190 grace (config/sign-on-grace.json)
 * @param {{ send }|null} d.sot the SOT client (src/sot.js); null sends no plan status
 * @param {{ canRepeat, repeat, unable }} [d.pilotVoices] what the simulated pilots say when asked, and to what they turn down (voices/index.js)
 * @param {{ of(field) }} [d.networks] ground/network.js's; default the shipped files'
 * @param {{ warn, error, info }} d.log
 */
function createFlightRuntime(d) {
  const { env, directory, kept, airspaces, trackStore, clock, wallClock, log } = d;
  const codes = kept.codeAllocator;
  const pointIndex = createPointIndex({ missionData: d.missionData, airspaces, published: d.publishedPoints, log });
  const phaseConfig = loadHintsConfig(readPath(CONFIG_NAME, env.CRCSYNC_EFSP_SURVEILLANCE_HINTS_PATH, env)).airborne;
  const trackView = createTrackView({ directory, missionData: d.missionData, pointIndex, airspaces, phaseConfig,
    transponders: d.transponders, convergenceAt: d.convergenceAt, pressureAltFt: d.pressureAltFt, now: () => clock.now() });

  const staffing = createStaffing({ directory, positionStores: kept.positionStores });
  const tracker = createTracker({ radar: d.radar ?? noRadars(() => wallClock.now()), trackView, settings: loadTrackerSettings(),
    whoseRadars: createWhoseRadars({ directory, staffed: staffing.staffed, holderHats: staffing.holderHats }) });

  const networks = d.networks ?? loadNetworks({ directory });
  let ships = null;    // bound below: it reads and tells the store
  let steering = null; // bound below: it reads them and steers them
  let tankers = null;  // bound below: it flies round them
  const thinker = createThinker(d.deckThread); // the slow part of a deck
  let deckUnits = null; // bound below: who stands on their decks
  let planLink = null; // bound below (P4): until then no flight has a plan target or a filed plan
  const noseNumbers = createNoseNumbers({ orders: d.dcsOrders ?? NO_DCS, wallClock, hasShips: d.dcsOrders !== undefined && directory.shipIds().length > 0 });
  codes.reserve(directory.fixedCodes());
  const lookupsFor = createLookups({ directory, positionStores: kept.positionStores, trackStore, trackView, pointIndex, airspaces, coastViewOf: tracker.viewOf, procedureOf: d.procedureOf,
    canTaxiOf: canTaxiOver(networks), freeCode: () => codes.free({ now: wallClock.now() }),
    shipMotionOf: (ship) => ships?.motionOf(ship) ?? null, shipPositionOf: (ship) => ships?.positionOf(ship) ?? null, shipSteeringOf: (ship) => steering?.viewOf(ship) ?? null,
    shipTankersOf: (ship) => tankers?.viewOf(ship) ?? null, minutesToDeckOf: (ship, id) => tankers?.minutesToDeck(ship, id) ?? null,
    deckUnitsOf: (ship) => deckUnits?.deckUnitsOf(ship) ?? NO_UNITS, deckThoughtOf: thinker.of,
    noseOf: (name) => noseNumbers.of(name), finalBearingOf: (ship) => ships?.finalBearingOf(ship) ?? null, coastNmAt: (lat, lon) => ships?.coastNmAt(lat, lon) ?? null,
    planTargetOf: (id, w) => (planLink ? planLink.planTargetOf(id, w) : null),
    filedPlanOf: (id, w) => (planLink ? planLink.filedPlanOf(id, w) : null),
    adoptablePlanOf: (id, hat, w) => (planLink ? planLink.adoptablePlanOf(id, hat, w) : null) });
  const store = createFlightStore({ env, clock, wallClock, directory, lookupsFor, log, signOnGraceMs: d.signOnGraceMs, codeAllocator: codes });
  ships = createShips({ directory, store, trackStore, terrainStore: d.terrainStore ?? null, weather: d.weather ?? (() => null),
    observationAt: d.observationAt ?? (() => null), convergenceAt: d.convergenceAt, toMagnetic: d.toMagnetic ?? (() => null),
    stationsOf: (ship) => steering?.stationsOf(ship) ?? null, comingFinal: (ship) => steering?.comingFinal(ship) ?? null, wallClock, log });
  steering = createSteering({ env, directory, store, ships, areas: airspaces, terrainStore: d.terrainStore ?? null, weather: d.weather ?? (() => null), lookupsFor, staffing,
    toMagnetic: d.toMagnetic ?? (() => null), orders: d.dcsOrders ?? NO_DCS, clock, wallClock, log });
  tankers = createTankers({ directory, store, trackStore, ships, routeOf: steering.orderedRouteOf, weather: d.weather ?? (() => null), convergenceAt: d.convergenceAt, lookupsFor,
    orders: d.dcsOrders ?? NO_DCS, clock, wallClock, log });
  const rescue = createRescue({ directory, store, trackStore, ships, routeOf: steering.orderedRouteOf, weather: d.weather ?? (() => null), convergenceAt: d.convergenceAt, lookupsFor,
    orders: d.dcsOrders ?? NO_DCS, clock, wallClock, log });
  const decks = createDecks({ directory, store, ships, trackStore, orders: d.dcsOrders ?? NO_DCS, clock, wallClock, helicoptersOn: rescue.onDeck });
  deckUnits = createDeckUnits({ ships, store, directory, towedOf: decks.towedOf, lostOf: decks.lostOf, helicoptersOn: rescue.onDeck });
  const leftStanding = createLeftStanding({ directory, store, ships, trackStore, lookupsFor, staffed: staffing.staffed, orders: d.dcsOrders ?? NO_DCS, clock, wallClock, log });
  const cameBack = createCameBack({ store, clock });
  const dcsCase = createDcsCase({ directory, ships, trackStore, orders: d.dcsOrders ?? NO_DCS, wallClock });
  const deckLights = createDeckLights({ directory, ships, store, trackStore, orders: d.dcsOrders ?? NO_DCS, wallClock, log });
  store.onReset(() => { noseNumbers.reset(); steering.reset(); tankers.reset(); rescue.reset(); deckUnits.clear(); decks.reset(); leftStanding.reset(); thinker.reset(); cameBack.reset(); });
  const shipPicture = createShipPicture({ ships, store, directory, toMagnetic: d.toMagnetic ?? (() => null), windNow: () => deckAir((d.weather ?? (() => null))()), orderedNow: steering.orderedNow, windowsNow: steering.windowsNow, layoutNow: steering.layoutNow, cameBackTo: cameBack.of, dcsCaseOf: dcsCase.of,
    lookupsFor, fieldAt: (icao) => pointIndex()?.airports.get(icao) ?? null, clock });
  const feed = createWorldFeed({ store, trackStore, trackView, tracker, lookupsFor, airspaces, clock, wallClock, log });
  const shipAircraft = createShipAircraftFeed({ store, codes, lookupsFor, wallClock, log });
  const routing = planRoutingOf({ env, directory, airspaces, trackStore, missionData: d.missionData, log });
  planLink = createPlanLink({ store, routing, sot: d.sot, codes, clock, wallClock, log, cover: lookupsFor.cover });
  // ERAM's airspace probe (S4 Task 17) on the strip of the flight's holder.
  const probe = createProbeView({ areas: airspaces, pointIndex, lookupsFor, clock, config: loadAlertingConfig().airspaceProbe });
  const filedOf = (id) => planLink.filedOf(id);
  const ahead = createAheadView({ pointIndex, lookupsFor, filedOf, endGeometry: directory.endGeometry, clock });
  const listRowsOf = createListRows({ wayOf: createWays({ pointIndex, lookupsFor, filedOf, clock, endGeometry: directory.endGeometry }), lookupsFor, directory, filedOf, clock });
  const commands = createCommands({ store, directory, planLink, codes, lookupsFor, clock, feed, pilotVoices: d.pilotVoices });
  const startedWall = wallClock.now();
  const ownSectors = createOwnSectors({ store, commands, lookupsFor, directory, staffing, log,
    graceOver: () => graceOver(wallClock.now(), startedWall, d.signOnGraceMs) });
  const wire = createFlightWire({ store, staffing, directory, planLink, codes, lookupsFor, clock, wallClock, feed, probe, ahead, listRowsOf, commands, tracker });

  const identity = identityFeed(store);
  const adapters = {
    identity,
    trackControlOf: trackControlOf(store),
    flightControlOf: flightControlOf(store),
    alertsAsTracked: alertsAsTracked(store),
  };
  const tickers = [
    { name: 'ships', periodMs: TICK_MS, tick: () => { noseNumbers.tick(); ships.tick(); deckUnits.note(); dcsCase.tick(); deckLights.tick(); } },
    { name: 'ship-steering', periodMs: TICK_MS, tick: () => steering.tick() },
    { name: 'ship-tankers', periodMs: TICK_MS, tick: () => tankers.tick() },
    { name: 'ship-rescue', periodMs: TICK_MS, tick: () => rescue.tick() },
    { name: 'flight-recheck', periodMs: TICK_MS, tick: () => { feed.tick(); wire.tick(); } },
    { name: 'ship-decks', periodMs: TICK_MS, tick: () => { decks.tick(); leftStanding.tick(); } },
    { name: 'ship-aircraft', periodMs: TICK_MS, tick: () => shipAircraft.tick() },
    { name: 'own-sectors', periodMs: TICK_MS, tick: () => ownSectors.tick() },
    { name: 'flight-plans', periodMs: TICK_MS, tick: () => planLink.tick() },
  ];
  return { directory, tracker, trackView, lookupsFor, store, ships, shipPicture, dcsCase, deckLights, steering, tankers, decks, deckUnits, feed, planLink, staffing, commands, wire, adapters, tickers, pointIndex, networks };
}

module.exports = { createFlightRuntime };
