'use strict';

// The ships that crc-sync steers (docs/adr/0224): those whose facility file says so (`steering`, facility/schema-ship-steering.js).
// Once a second, after they are measured (ships/index.js): the route (route-keeper.js), who steers (helm.js), the escorts' stations; and
// every ten seconds the orders to DCS (dcs-ships.js), for those with `orders` only. Routes run on mission time, orders on wall time.
//   tick()              the ticker `ship-steering`
//   reset()             another mission: every route is forgotten
//   stationsOf(ship)    Map DCS unit -> { lat, lon, minutes, isWaiting }: where each escort belongs now; null for a ship nobody steers
//   comingFinal(ship)   { finalDeg, isOnIt } of the next leg that lands, true degrees; null by hand, with none ahead, or while DCS does not take
//                       her orders: a bearing told to pilots is one she will really be on
//   orderedRouteOf(ship)  the route DCS sails her on; null while it does not: nobody steers her, or not by crc-sync
//   orderedNow(ship)    { courseDeg, kt } she is steered to now, by hand or at the end of her turn; null: nobody steers her, or no route
//   windowsNow(ship)    window id -> { courseDeg, kt } of the leg she sails for it; {} without a plan
//   layoutNow(ship)     { axisDeg, stations }: how her formation is laid out as seen from her, for the picture (../picture.js)
//   viewOf(ship)        what her Positions are shown (`steering` of her place, wire/ship-view.js); null for a ship nobody steers
// While she, her sea or the wind is unknown nothing is guessed: she keeps the route she has, and without one she gets no order.

const { deckAir } = require('../../../ship/measured/deck-air.js');
const { pointsOnRoute } = require('../../../ship/ship-points.js');
const { escortWays, escortsNow } = require('../../../ship/escort-way.js');
const { axisAt } = require('../../../ship/route-reads.js');
const { isInFairway } = require('../../../ship/fairway.js');
const { placeOf, stationAt } = require('../../../ship/stations.js');
const { edgeMinOf } = require('../../../ship/hand-route.js');
const { LIMITS, MINUTE_MS } = require('../../../flight/ship/limits.js');
const { isToLock } = require('../../../flight/ship/due.js');
const { holdsShip, deckIsOpen, windowsOf } = require('../../../flight/ship/reads.js');
const { placesOf, orderedStations } = require('../../../flight/ship/formations.js');
const { nearestStations } = require('./nearest.js');
const { ROLES } = require('../../../facility/roles.js');
const { createWorldSend } = require('../../world-feed/world-send.js');
const { createSeaCharts } = require('./sea-charts.js');
const { createRouteKeeper } = require('./route-keeper.js');
const { createRouteFile } = require('./route-file.js');
const { createHelm } = require('./helm.js');
const { createDcsShips } = require('./dcs-ships.js');
const { trackOf } = require('./track-view.js');

const EDGE_SHIFT_MS = 1.5 * MINUTE_MS; // the edge is worked out in whole minutes: it is shown anew only when it moved by more

/**
 * @param {object} d
 * @param {object} d.env @param {object} d.directory @param {object} d.store the flight store
 * @param {{ positionOf, escortsOf, unitNameOf, isFresh, coastNmAt }} d.ships the measured ones @param {object} d.areas src/airspace/areas.js
 * @param {{ grid }|null} d.terrainStore @param {() => object|null} d.weather sim.weather's value
 * @param {(world) => object} d.lookupsFor @param {{ staffed(pos) }} d.staffing
 * @param {(trueDeg, lat, lon) => number|null} [d.toMagnetic]
 * @param {{ canAsk, ask }} d.orders src/dcs-orders.js @param {{ now() }} d.clock mission time @param {{ now() }} d.wallClock
 * @param {{ warn, error }} d.log
 */
function createSteering({ env, directory, store, ships, areas, terrainStore, weather, lookupsFor, staffing, toMagnetic = () => null, orders, clock, wallClock, log }) {
  const steered = directory.shipIds().filter(ship => directory.steeringOf(ship) !== null);
  const steering = new Map(steered.map(ship => [ship, directory.steeringOf(ship)]));
  const bridges = new Map(steered.map(ship => [ship, directory.positionsWithRole(ROLES.CV_BRIDGE).filter(p => directory.shipsOf(p).includes(ship))]));
  const file = createRouteFile({ env, log });
  const keeper = createRouteKeeper({ kept: steered.length ? file.read() : {} });
  const charts = createSeaCharts({ directory, areas, terrainStore, coastNmAt: ships.coastNmAt });
  const helm = createHelm();
  const dcs = createDcsShips({ orders, wallClock, log });
  const sender = createWorldSend({ store, log });
  const edges = new Map(); // ship -> when she leaves her sea as she goes, null while nobody has to know
  const deckDegOf = (ship) => directory.deckOf(ship).landingAreaDeg;
  const orderOf = (ship) => store.world().places[ship].facts.shipOrder;

  /** A course where she is, as pilots are told it: 1 to 360. */
  function magneticAt(ship, trueDeg) {
    const her = ships.positionOf(ship);
    const deg = her && toMagnetic(trueDeg, her.lat, her.lon);
    return deg === null ? null : (Math.round(deg) + 359) % 360 + 1;
  }

  /** The escorts that are there: by short name, where they are. */
  const escortsOf = (ship) => Object.fromEntries(ships.escortsOf(ship).filter(e => e.id !== null && e.state !== 'LOST' && e.at !== null).map(e => [e.id, e.at]));

  /** Everything the escorts are steered by, or null while she has no route or is not seen. */
  function formationNow(ship) {
    const route = keeper.routeOf(ship);
    return route && { escorts: escortsOf(ship), stations: placesOf(store.world(), ship, steering.get(ship)), route, now: clock.now(), deckDeg: deckDegOf(ship) };
  }

  /** She really gets her orders: the file says so, and DCS takes them. */
  const isSteered = (ship) => steering.get(ship).orders && dcs.takes(ships.unitNameOf(ship));

  function noteEdge(ship, edgeMin, now) {
    const [was, at] = [edges.get(ship) ?? null, edgeMin === null ? null : now + edgeMin * MINUTE_MS];
    if (was === null || at === null || Math.abs(at - was) > EDGE_SHIFT_MS) edges.set(ship, at);
  }

  /** A start BRIDGE just gave is one she can make, or becomes the first she can; by hand, or where no route can be made, nobody can say and it stands.
   *  @returns {boolean} one was moved */
  function settleNew(ship, route) {
    let isMoved = false;
    const isManual = orderOf(ship).state === 'MANUAL';
    for (const w of windowsOf(store.world(), ship).filter(x => x.isNew)) {
      const plan = route?.windows[w.id];
      if (plan && !isManual && !(plan.lateMin > 0) && isToLock(w, clock.now())) continue; // that makes another route
      const startAt = !isManual && plan?.lateMin > 0 ? { startAt: Math.ceil(plan.startAt / MINUTE_MS) * MINUTE_MS } : {};
      const item = sender.send({ source: 'world', subjectId: ship, fact: 'airPlan', kind: 'settle', args: { window: w.id, ...startAt } });
      isMoved ||= item !== null && startAt.startAt !== undefined;
    }
    return isMoved;
  }

  /** Each escort gets the station nearest to it, once: when a mission begins and all of them are seen. */
  function settleStations(ship) {
    const order = orderOf(ship), formation = formationNow(ship);
    if (order.state !== 'TRACK_CONTROL' || order.values.stations !== null || !formation) return;
    const { name, stations } = orderedStations(store.world(), ship, steering.get(ship));
    if (!Object.keys(stations).every(id => formation.escorts[id])) return;
    const places = Object.fromEntries(Object.entries(formation.stations).map(([id, station]) => [id, stationAt(formation.route, station, formation.now)]));
    if (!Object.values(places).every(Boolean)) return;
    sender.send({ source: 'world', subjectId: ship, fact: 'shipOrder', kind: 'settle', args: { formation: name, stations: nearestStations(formation.escorts, places, stations) } });
  }

  function steer(ship, wind) {
    const her = ships.positionOf(ship);
    if (!her) return;
    const now = clock.now();
    const world = store.world();
    const isHeld = holdsShip(world, ship).length > 0;
    const chart = charts.of(ship);
    const situation = { ship, now, her, world, chart, wind, deckDeg: deckDegOf(ship), isHeld };
    let route = keeper.keep(situation);
    if (settleNew(ship, route)) route = keeper.keep({ ...situation, world: store.world() });
    const order = orderOf(ship);
    const edgeMin = isHeld || order.state === 'MANUAL' ? edgeMinOf(chart, her, her.courseDeg, her.kt) : null;
    noteEdge(ship, edgeMin, now);
    if (!isSteered(ship)) return;
    settleStations(ship);
    const due = helm.due(ship, { order, route, her, edgeMin, isHeld, isDeckOpen: deckIsOpen(world, ship, lookupsFor(world)),
      isBridgeStaffed: bridges.get(ship).some(p => staffing.staffed(p)), tryPlan: () => keeper.tryPlan(situation), wallNow: wallClock.now() });
    if (due && sender.send({ source: 'world', subjectId: ship, fact: 'shipOrder', ...due })) keeper.keep({ ...situation, world: store.world() });
  }

  /** What DCS is told of her and her escorts now; none of a ship whose last report is old. */
  function waysOf(ship) {
    const her = ships.positionOf(ship);
    if (!steering.get(ship).orders || !her || !ships.isFresh(ship)) return [];
    const formation = formationNow(ship);
    const points = formation && pointsOnRoute({ route: formation.route, now: formation.now, ship: her });
    if (!points) return [];
    const { escorts } = steering.get(ship);
    return [{ name: ships.unitNameOf(ship), points }, ...Object.entries(escortWays(formation)).map(([id, way]) => ({ name: escorts[id], points: way.points }))];
  }

  return {
    tick() {
      if (!steered.length) return;
      const wind = deckAir(weather());
      for (const ship of steered) steer(ship, wind);
      sender.endPass();
      file.write(keeper.all());
      if (dcs.isDue()) dcs.send(steered.flatMap(waysOf));
    },
    reset() {
      keeper.clear();
      edges.clear();
    },
    stationsOf(ship) {
      const formation = steering.has(ship) ? formationNow(ship) : null;
      if (!formation) return null;
      const ways = escortsNow(formation);
      return new Map(ships.escortsOf(ship).filter(e => ways[e.id]).map(({ unit, id }) => [unit,
        { ...stationAt(formation.route, formation.stations[id], formation.now), minutes: ways[id].minutes, isWaiting: ways[id].isWaiting }]));
    },
    comingFinal(ship) {
      const route = steering.has(ship) && isSteered(ship) && orderOf(ship).state === 'TRACK_CONTROL' ? keeper.routeOf(ship) : null;
      const leg = route?.legs.find(l => l.lands && l.closeAt > clock.now()) ?? null;
      return leg && { finalDeg: leg.finalDeg, isOnIt: clock.now() >= leg.startAt };
    },
    orderedRouteOf: (ship) => (steering.has(ship) && isSteered(ship) ? keeper.routeOf(ship) : null),
    orderedNow(ship) {
      if (!steering.has(ship)) return null;
      const { state, values: { courseDeg, kt } } = orderOf(ship);
      if (state === 'MANUAL') return { courseDeg, kt };
      const now = clock.now();
      return trackOf(keeper.routeOf(ship)).find(s => s.toAt > now) ?? null;
    },
    windowsNow(ship) {
      const route = steering.has(ship) && orderOf(ship).state === 'TRACK_CONTROL' ? keeper.routeOf(ship) : null;
      return Object.fromEntries((route?.legs ?? []).flatMap(leg => leg.windows.map(id => [id, { courseDeg: leg.courseDeg, kt: leg.kt }])));
    },
    /** How her formation is laid out now: the course it is laid on and, by escort, where its station is seen from her; `isInWay`: that place is on the
     *  approach or departure path of jets, which the plane guard's is meant to be. `axisDeg` null while she has no route. */
    layoutNow(ship) {
      const [route, her] = steering.has(ship) ? [keeper.routeOf(ship), ships.positionOf(ship)] : [null, null];
      const axisDeg = route && her ? axisAt(route, clock.now()) : null;
      if (axisDeg === null) return { axisDeg: null, stations: {} };
      const guide = { lat: her.lat, lon: her.lon, courseDeg: axisDeg };
      return { axisDeg, stations: Object.fromEntries(Object.entries(placesOf(store.world(), ship, steering.get(ship))).map(([id, station]) => [id, {
        bearingDeg: (station.from === 'HEADING' ? her.courseDeg : axisDeg) + station.bearingDeg, nm: station.nm,
        isInWay: station.from === 'AXIS' && isInFairway(guide, deckDegOf(ship), placeOf(guide, axisDeg, station)) }])) };
    },
    viewOf(ship) {
      if (!steering.has(ship)) return null;
      const route = orderOf(ship).state === 'TRACK_CONTROL' ? keeper.routeOf(ship) : null;
      const { escorts, formations } = steering.get(ship);
      const { name, stations } = orderedStations(store.world(), ship, steering.get(ship));
      const seen = new Map(ships.escortsOf(ship).map(e => [e.id, e]));
      return {
        isOrdered: isSteered(ship), windows: route?.windows ?? {}, track: trackOf(route).map(t => ({ ...t, magneticDeg: magneticAt(ship, t.courseDeg) })), edgeAt: edges.get(ship) ?? null, formation: name, stations, formations, stationNm: LIMITS.stationNm,
        legs: (route?.legs ?? []).map(({ courseDeg, finalDeg, kt, startAt, steadyAt, closeAt, lands, windows }) => ({ courseDeg, brcDeg: magneticAt(ship, courseDeg), finalDeg, kt, startAt, steadyAt, closeAt, lands, windows })),
        escorts: Object.keys(escorts).map(id => ({ id, unit: seen.get(id)?.unit ?? null, state: seen.get(id)?.state ?? null, minutes: seen.get(id)?.minutes ?? null })),
      };
    },
    /** @returns {Route|null} the one she is on, for the tests */
    routeOf: keeper.routeOf,
  };
}

module.exports = { createSteering };
