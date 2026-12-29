'use strict';

// The recovery tankers crc-sync flies (docs/adr/0225): those whose facility file says so (`tanker.orders`, facility/schema-ship-tanker.js). Once a second, after
// the ships are measured and steered:
//   the deck      who is to stand there (on-deck.js), and engines on when a catapult launches
//   the records   that this ship aircraft is a tanker and for which recovery, its hose, its fuel; it is made, launched and landed as every jet
//   the air       where it flies (pilot.js), who is on the hose (hose.js: then it gets no order), and home (going-home.js)
//   tick()              the ticker `ship-tankers`
//   refuel(event)       DCS says a jet takes fuel or stops: { unit, isOn }
//   minutesToDeck(ship, flightId)   the lookup: until this jet is at her deck, as it flies now
//   viewOf(ship)        what her Positions are shown of them beside the records; null: she has none
//   useHook(hook)       src/ground/hook.js, once it is there: it lets them taxi (taxi.js) and begins their approach (homing.js)
//   reset()             another mission
// Ways and records run on mission time, orders on wall time.

const { haversineM } = require('../../../geo.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { assignedLevel } = require('../../../flight/read-subject.js');
const { allOf, isOnDeck } = require('../../../flight/ship-aircraft/reads.js');
const { openTankings, endTankings } = require('../../../flight/ship/tankers.js');
const { windowsOf, caseOf } = require('../../../flight/ship/reads.js');
const { endOf } = require('../../../flight/ship/windows.js');
const { spotFor, catapultTrouble } = require('../../../flight/ship/deck/to-catapult.js');
const { framesOf } = require('../../../ship/flown/frames.js');
const give = require('../../../ship/tanker/give.js');
const { TANKER } = require('../../../ship/tanker/tuning.js');
const { windAt } = require('../../../wind.js');
const { createWorldSend } = require('../../world-feed/world-send.js');
const { measured } = require('../find.js');
const { slotsOf, forget, seen, hasLanded, unitOf } = require('./slots.js');
const { deckPlan, mayStart, spotAnew } = require('./on-deck.js');
const { goesHome } = require('./going-home.js');
const { createHose } = require('./hose.js');
const { createTaxi } = require('./taxi.js');
const { createHoming } = require('./homing.js');
const { createTankerOrders } = require('./orders.js');
const { nextOrder, planOf } = require('./pilot.js');
const { noteArrival, createSettling } = require('../flown/slot.js');

const SEC = 1000;
const START_AGAIN_MS = 5 * MINUTE_MS;
const CLIMB_MS = MINUTE_MS;       // the first minute is DCS's own climb
const SWEET_MS = 3 * MINUTE_MS;   // the package check, after it is up
const FUEL_MS = MINUTE_MS;
const LANDED_MS = 3 * MINUTE_MS;  // it clears the landing area first
const REMOVE_AGAIN_MS = 20 * SEC;
const ABOVE_DECK_M = 50;          // one without a record flies when it is higher
const HOME_AGAIN_MS = 35 * MINUTE_MS;
const M_PER_NM = 1852;

/**
 * @param {object} d
 * @param {object} d.directory @param {object} d.store the flight store @param {{ getAll(), clears }} d.trackStore
 * @param {{ positionOf, unitNameOf, isFresh }} d.ships the measured ones @param {(ship) => Route|null} d.routeOf the way she is steered
 * @param {() => object|null} d.weather sim.weather's value @param {(lat, lon) => number|null} d.convergenceAt
 * @param {(world) => object} d.lookupsFor @param {{ canAsk, ask }} d.orders src/dcs-orders.js
 * @param {{ now() }} d.clock mission time @param {{ now() }} d.wallClock @param {{ info, warn }} d.log
 */
function createTankers({ directory, store, trackStore, ships, routeOf, weather, convergenceAt, lookupsFor, orders, clock, wallClock, log }) {
  const slots = slotsOf(directory);
  const tankerShips = [...new Set(slots.map(s => s.ship))];
  const sender = createWorldSend({ store, log });
  const hose = createHose({ sender, store });
  const dcs = createTankerOrders({ orders, clock, wallClock, windAt: (altM) => windAt(weather(), altM), log });
  const taxi = createTaxi({ wallClock, log });
  const homing = createHoming({ wallClock, log });
  const missing = new Map(); // ship -> on-deck.js's
  const spentIds = new Map(); // window id -> Set of the records that flew for it and are over
  const isSettled = createSettling({ trackStore, wallClock, onAnew: () => dcs.linkAnew(slots) });

  const tell = (subjectId, fact, kind, args = {}) => sender.send({ source: 'world', subjectId, fact, kind, args });
  const tracksNow = () => trackStore.getAll().filter(t => t.simulated !== true);

  function memberOf(slot, tracks, world) {
    const { track, aircraft } = seen({ slot, tracks, world });
    const isAboard = track !== null && hasLanded(world, Number(track.id));
    const isUp = aircraft !== null ? !isOnDeck(world, aircraft) : track !== null && !isAboard && track.alt > ABOVE_DECK_M;
    return { slot, track, aircraft, isAboard, isUp };
  }

  /** One that has flown and is over, landed or lost. Kept beyond its record, which leaves the world after a quarter of an hour. */
  function noteSpent(world) {
    for (const a of allOf(world)) {
      const { window } = a.facts.tanker.values;
      if (a.life.state !== 'ENDED' || window === null || a.facts.launch.values.offAt === null) continue;
      if (!spentIds.has(window)) spentIds.set(window, new Set());
      spentIds.get(window).add(a.id);
    }
  }

  /** A unit that has appeared, or did not in time, or is gone from the deck without our word. */
  function noteArrivals(crew) {
    const wall = wallClock.now();
    for (const { slot, track, aircraft, isUp, isAboard } of crew) {
      slot.strangerAt = track && !aircraft ? slot.strangerAt ?? wall : null;
      noteArrival({ slot, isThere: track !== null, isUp, isAboard, wall, dcs });
    }
  }

  function workDeck(ship, crew) {
    const world = store.world();
    const now = { mission: clock.now(), wall: wallClock.now() };
    const plan = deckPlan({ world, ship, crew, spentFor: (window) => spentIds.get(window)?.size ?? 0, now, troubleOf: (unit, launch) => catapultTrouble(world, ship, lookupsFor(world), unit, launch) });
    missing.set(ship, plan.missing);
    for (const { member: { slot, aircraft }, window } of plan.serve) {
      if (aircraft.side === null) sender.send({ source: 'world', link: { subjectId: aircraft.id, side: slot.side } });
      if (tell(aircraft.id, 'tanker', aircraft.facts.tanker.state === 'NONE' ? 'assign' : 'serve', { window })) slot.asked = null;
    }
    for (const { slot, window, launch } of plan.put) {
      const spot = ships.isFresh(ship) ? spotFor(world, ship, lookupsFor(world), launch) : undefined;
      if (spot !== undefined) dcs.spawn(slot, window, ships.unitNameOf(ship), spot ?? {});
    }
    for (const { slot, isAboard } of plan.remove) {
      slot.asked = null;
      if (isAboard) slot.landedAt ??= now.wall;
      const isDue = !isAboard || now.wall - slot.landedAt >= LANDED_MS;
      if (isDue && now.wall - (slot.removedAt ?? -Infinity) >= REMOVE_AGAIN_MS) dcs.remove(slot);
    }
    for (const { slot, track, aircraft, isUp, isAboard } of crew) {
      if (!track || !aircraft || isUp || isAboard) continue;
      const isStarted = slot.startedAt !== null && now.wall - slot.startedAt < START_AGAIN_MS;
      const its = [store.world(), ship, store.world().shipAircraft[aircraft.id], lookupsFor(store.world())];
      const spot = slot.startedAt === null ? spotAnew(...its) : null;
      if (spot && now.wall - (slot.removedAt ?? -Infinity) >= REMOVE_AGAIN_MS) dcs.remove(slot);
      if (spot !== null) continue;
      if ((isStarted && !taxi.isDue(slot)) || !mayStart(...its)) continue;
      if (isStarted) taxi.ask(slot);
      else dcs.start(slot, ships.unitNameOf(ship));
    }
  }

  const altOf = (world, aircraft) => {
    const level = assignedLevel(world.flights[aircraft?.flightId]?.facts.vertical.values);
    return level ? level.lo * 100 : TANKER.usualFt;
  };

  /** Pounds now: read, less what it has burnt since. */
  const fuelOf = ({ fuel }) => (fuel ? fuel.lb - TANKER.burnLbPerH * (clock.now() - fuel.at) / (60 * MINUTE_MS) : null);

  function tellFuel({ slot, aircraft }) {
    const lb = fuelOf(slot);
    if (lb === null || !aircraft) return;
    const { window, fuelLb, giveLb } = aircraft.facts.tanker.values;
    const w = windowsOf(store.world(), aircraft.ship).find(x => x.id === window);
    const now = { fuelLb: Math.max(0, Math.round(lb / 100) * 100), giveLb: give.giveOf(lb, w ? (endOf(w) - clock.now()) / MINUTE_MS : 0) };
    if (now.fuelLb !== fuelLb || now.giveLb !== giveLb) tell(aircraft.id, 'tanker', 'report', now);
  }

  function commence(aircraft) {
    const is = aircraft && store.world().shipAircraft[aircraft.id];
    if (is?.life.state !== 'ACTIVE' || is.facts.recovery.state === 'COMMENCED') return;
    tell(is.id, 'recovery', 'seen');
    for (const end of endTankings(is.flightId ? openTankings(store.world(), is.flightId) : [])) sender.send({ source: 'world', ...end });
  }

  function goHome({ slot, aircraft }, shipUnit, s) {
    const step = homing.next(slot, s);
    if (step?.land) dcs.home(slot, shipUnit, (answer) => { commence(aircraft); homing.landed(slot, answer, directory.deckOf(slot.ship)); });
    else if (step?.way) { dcs.fly(slot, step.way, planOf(s)); commence(aircraft); }
  }

  function flyOne(ship, member, tracks) {
    const { slot, track } = member;
    const world = store.world();
    const aircraft = member.aircraft && world.shipAircraft[member.aircraft.id];
    const [now, wall] = [clock.now(), wallClock.now()];
    slot.leftAt ??= aircraft?.facts.launch.values.offAt ?? now;
    if (aircraft?.facts.tanker.state === 'UNCHECKED' && now - slot.leftAt >= SWEET_MS) tell(aircraft.id, 'tanker', 'sweet');
    tellFuel({ slot, aircraft });
    const isGoing = aircraft ? aircraft.facts.recovery.state === 'COMMENCED' : slot.homeAt !== null;
    if (now - slot.leftAt < CLIMB_MS || !dcs.canSend(slot) || hose.isBusy(member, tracks, world)) return;
    const [her, unit] = [ships.positionOf(ship), ships.unitNameOf(ship)];
    if (!her || !unit || !ships.isFresh(ship)) return;
    if (isGoing && slot.homing === null) slot.homeAt ??= wall; // told before a restart
    const at = measured(track, convergenceAt);
    if (!at || at.courseDeg === null || at.kt === null) return;
    const place = { lat: at.lat, lon: at.lon, courseDeg: at.courseDeg, kt: at.kt };
    const frameAt = framesOf({ route: routeOf(ship), her, now });
    const home = { place, frameAt, altFt: TANKER.final.ft, deckDeg: directory.deckOf(ship).landingAreaDeg, flyingCase: caseOf(world, ship), now };
    if (slot.homeAt !== null && wall - slot.homeAt < HOME_AGAIN_MS && !homing.again(slot, home)) return;
    const isAnotherComing = slots.some(o => o !== slot && o.ship === ship && o.homing !== null && o.homeAt === null); // one way, one height: one after the other
    if (isGoing || slot.homing !== null || (!isAnotherComing && goesHome({ world, ship, aircraft, fuelLb: fuelOf(slot), now }))) { goHome({ slot, aircraft }, unit, home); return; }
    const s = { place, frameAt, altFt: altOf(world, aircraft),
      tankings: aircraft?.flightId ? openTankings(world, aircraft.flightId) : [], now, deckAt: (id) => { const min = minutesToDeck(ship, id); return min === null ? null : now + min * MINUTE_MS; } };
    const order = nextOrder(slot, s);
    if (order?.way) dcs.fly(slot, order.way, planOf(s));
    else if (order) dcs.speed(slot, order.kt, { course: at.courseDeg, altFt: s.altFt });
  }

  /** Null unless it is on its way down and both are seen. */
  function minutesToDeck(ship, flightId) {
    const world = store.world();
    const unit = unitOf(world, flightId);
    const isComing = allOf(world).some(a => a.life.state === 'ACTIVE' && a.ship === ship && a.flightId === flightId && a.facts.recovery.state === 'COMMENCED');
    const track = unit === null || !isComing ? null : tracksNow().find(t => Number(t.id) === unit);
    const [jet, her] = [track ? measured(track, convergenceAt) : null, ships.positionOf(ship)];
    return jet && her && jet.kt !== null ? give.minutesToDeck({ rangeNm: haversineM(jet.lat, jet.lon, her.lat, her.lon) / M_PER_NM, kt: jet.kt, shipKt: her.kt }) : null;
  }

  function phaseOf({ slot, track, aircraft, isUp, isAboard }) {
    if (!track) return slot.asked ? 'COMING_UP' : null;
    if (isAboard) return 'ABOARD';
    if (!isUp) return slot.startedAt === null ? 'ON_DECK' : 'STARTED';
    if (slot.homeAt !== null || aircraft?.facts.recovery.state === 'COMMENCED') return 'HOME';
    return slot.way === null ? 'CLIMB' : slot.way.kind === 'HAWK' && slot.pastHawk?.isPast !== false ? 'RACETRACK' : slot.way.kind;
  }

  return {
    tick() {
      if (!slots.length) return;
      const tracks = tracksNow();
      if (!isSettled(tracks)) return;
      noteSpent(store.world());
      const crewOf = (ship) => slots.filter(s => s.ship === ship).map(slot => memberOf(slot, tracks, store.world()));
      for (const ship of tankerShips) { const crew = crewOf(ship); noteArrivals(crew); workDeck(ship, crew); }
      const flying = tankerShips.flatMap(crewOf).filter(m => m.track && m.isUp);
      hose.tick({ members: flying, tracks, now: clock.now() });
      dcs.fuel(flying.map(m => m.slot).filter(s => clock.now() - s.fuelAskedAt >= FUEL_MS));
      for (const m of flying) flyOne(m.slot.ship, m, tracks);
      sender.endPass();
    },
    refuel: slots.length ? hose.refuel : () => {},
    minutesToDeck,
    useHook(hook) { taxi.use(hook); homing.use(hook); },
    viewOf(ship) {
      if (!directory.tankerOf(ship)) return null;
      const [tracks, world] = [tracksNow(), store.world()];
      return { missing: missing.get(ship) ?? [], tankers: slots.filter(s => s.ship === ship).map((slot) => {
        const member = memberOf(slot, tracks, world);
        const isHawking = slot.way?.kind === 'HAWK' && slot.pastHawk?.isPast === false;
        return { side: slot.side, callsign: slot.callsign, mhz: slot.mhz, tacan: slot.tacan, aircraft: member.aircraft?.id ?? null, phase: phaseOf(member),
          besideAt: isHawking ? Math.round(slot.way.points[slot.way.goal].at) : null };
      }) };
    },
    reset() {
      slots.forEach(forget);
      hose.clear();
      missing.clear();
      spentIds.clear();
    },
  };
}

module.exports = { createTankers };
