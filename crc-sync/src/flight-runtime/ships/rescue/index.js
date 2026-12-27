'use strict';

// The plane guard helicopters crc-sync flies (docs/adr/0230), one for each ship whose facility file says so (`rescueHelicopter.orders`, facility/schema-ship-rescue.js). Once a
// second, after the ships are measured and steered:
//   on deck     put there before a window (when.js), on its own spot (spot.js: the lower ones are shut for some seconds first); it leaves by itself. Taken away when a
//               window opens, on a wrong spot, when it does not leave, and when it has landed
//   in the air  the pattern beside her while there is a window to be up for, else home
//   tick()            the ticker `ship-rescue`
//   onDeck(ship)      [{ unit, type, f, r, h }] while it stands there: one of the units on deck (ships/deck/units.js)
//   reset()           another mission
// It has no ship aircraft record, no flight and no voice: nobody controls it. Its way and the windows run on mission time, orders on wall time.

const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { windowsOf } = require('../../../flight/ship/reads.js');
const { deckOf } = require('../../../flight/ship/deck/room.js');
const { framesOf } = require('../../../ship/flown/frames.js');
const { rescueWay } = require('../../../ship/rescue/pattern.js');
const { RESCUE } = require('../../../ship/rescue/tuning.js');
const { frameOf } = require('../../../ship/measured/frame.js');
const { windAt } = require('../../../wind.js');
const { norm } = require('../../nav.js');
const { measured } = require('../find.js');
const { createFlownOrders } = require('../flown/orders.js');
const { planOf, holds } = require('../flown/keep-way.js');
const { BLANK, unitNameOf, noteArrival, createSettling } = require('../flown/slot.js');
const lua = require('./dcs-rescue-lua.js');
const { timesOf, isPutDue, isWanted, staysUp } = require('./when.js');
const { spotFor, isOnSpot } = require('./spot.js');

const SEC = 1000;
const SHUT_MS = (lua.SHUT_SEC - 8) * SEC; // so long after the spots are shut it may still be made: the order takes some seconds
const HOLD_MS = 20 * SEC;
const LOOK_MS = 3 * SEC;                  // it stands for so long before its spot is judged
const LEAVE_MS = 8 * MINUTE_MS;
const LANDED_MS = MINUTE_MS;
const REMOVE_AGAIN_MS = 20 * SEC;
const TAKE_OFF_MS = MINUTE_MS;            // DCS's own
const HOME_AGAIN_MS = 15 * MINUTE_MS;
const FUEL_MS = MINUTE_MS;
const DECK_M = 6;                         // no higher above a jet's height on deck: it stands

const EMPTY = Object.freeze({
  ...BLANK,
  shut: null,      // { at, spots: [no] }: the spots that are shut for it
  stoodAt: null,   // since when it stands on deck and has not flown
  isJudged: false, isWrong: false, // whether its spot was looked at, and is not its own
});

const slotsOf = (directory) => directory.shipIds().map(ship => ({ ship, rescue: directory.rescueOf(ship) })).filter(s => s.rescue?.orders)
  .map(({ ship, rescue: { type, side, callsign, mhz } }) => ({ ship, type, side, callsign, mhz, name: `CRCRES-${ship}-${side}`, ...EMPTY }));

/** @param {object} d as createTankers (ships/tanker/index.js) */
function createRescue({ directory, store, trackStore, ships, routeOf, weather, convergenceAt, lookupsFor, orders, clock, wallClock, log }) {
  const slots = slotsOf(directory);
  const dcs = createFlownOrders({ label: 'rescue helicopter', notOnDeck: 'the rescue helicopter does not stand on deck', lua, orders, clock, wallClock, windAt: (altM) => windAt(weather(), altM), log });
  const isSettled = createSettling({ trackStore, wallClock, onAnew: () => dcs.linkAnew(slots) });
  const tracksNow = () => trackStore.getAll().filter(t => t.simulated !== true);

  /** Where it is: null, not in the picture or the ship is not seen; `on` her deck as { f, r, h }, null in the air. */
  function lookAt(slot, tracks) {
    const track = tracks.find(t => t.name === unitNameOf(slot));
    const [at, her] = [track ? measured(track, convergenceAt) : null, ships.positionOf(slot.ship)];
    if (!at || !her) return null;
    const deck = directory.deckOf(slot.ship);
    const p = frameOf(her, deck).placeOf(at);
    return { ...at, isAtShip: p.isInHull, on: p.isInHull && at.altM - deck.shape.restM < DECK_M ? { f: p.aheadM, r: p.rightM, h: norm((at.headingDeg ?? her.headingDeg) - her.headingDeg) } : null };
  }

  /** The deck is not free: soon again, for it is no fault of DCS's. */
  function hold(slot, why) {
    if (slot.why !== why) log.warn('the rescue helicopter waits for the deck', { ship: slot.ship, side: slot.side, why });
    Object.assign(slot, { why, notBefore: wallClock.now() + HOLD_MS });
  }

  function put(slot, shipUnit) {
    if (slot.shut === null || wallClock.now() - slot.shut.at > SHUT_MS) {
      const [world, plan] = [store.world(), directory.deckPlanOf(slot.ship).plan];
      const lookups = lookupsFor(world);
      const spot = spotFor(plan, deckOf(world, slot.ship, lookups), lookups.deckUnits(slot.ship).here, clock.now());
      if (spot.why) { hold(slot, spot.why); return; }
      const at = wallClock.now();
      const spots = spot.shut.map((no) => { const [f, r] = plan.helicopters.spots[no]; return { no, f, r }; });
      dcs.send(slot, 'shut the other spots', lua.shutLua({ name: slot.name, ship: shipUnit, spots }), () => { slot.shut = { at, spots: spot.shut }; }, (answer) => dcs.wait(slot, answer?.why ?? 'NO_ANSWER'));
      return;
    }
    dcs.spawn(slot, null, shipUnit);
    if (slot.asked) slot.shut = null;
  }

  function workDeck(slot, is, times) {
    const wall = wallClock.now();
    slot.stoodAt ??= wall;
    if (slot.leftAt !== null) slot.landedAt ??= wall;
    if (!slot.isJudged && slot.landedAt === null && wall - slot.stoodAt >= LOOK_MS) Object.assign(slot, { isJudged: true, isWrong: !isOnSpot(directory.deckPlanOf(slot.ship).plan, is.on) });
    const isStuck = slot.landedAt === null && wall - slot.stoodAt >= LEAVE_MS;
    const isOver = slot.landedAt !== null && wall - slot.landedAt >= LANDED_MS;
    if (!(times.isRunning || (slot.landedAt === null && !isWanted(times)) || slot.isWrong || isStuck || isOver) || wall - (slot.removedAt ?? -Infinity) < REMOVE_AGAIN_MS) return;
    const why = slot.isWrong ? 'WRONG_SPOT' : isStuck ? 'DID_NOT_LEAVE' : null;
    dcs.remove(slot, () => { if (why) dcs.wait(slot, why); });
  }

  function fly(slot, is, times, shipUnit) {
    const [now, wall] = [clock.now(), wallClock.now()];
    if (!is.isAtShip) slot.leftAt ??= now; // hovering over the deck it has not left
    if (slot.leftAt === null || now - slot.leftAt < TAKE_OFF_MS || !dcs.canSend(slot)) return;
    if (!staysUp(times, { fuelLb: slot.fuel?.lb ?? null, isGoing: slot.homeAt !== null })) {
      if (slot.homeAt === null || wall - slot.homeAt >= HOME_AGAIN_MS) dcs.home(slot, shipUnit);
      return;
    }
    const s = { place: { lat: is.lat, lon: is.lon }, frameAt: framesOf({ route: routeOf(slot.ship), her: ships.positionOf(slot.ship), now }), altFt: RESCUE.altFt, now };
    if (slot.way !== null && holds(slot, s, RESCUE.keep)) return;
    const way = rescueWay({ from: s.place, now, frameAt: s.frameAt });
    if (way && dcs.fly(slot, way, planOf(s))) slot.homeAt = null;
  }

  function work(slot, tracks) {
    const shipUnit = ships.unitNameOf(slot.ship);
    if (!shipUnit || !ships.isFresh(slot.ship) || !ships.positionOf(slot.ship)) return;
    const isThere = tracks.some(t => t.name === unitNameOf(slot));
    const is = lookAt(slot, tracks);
    if (isThere && !is) return; // the map's grid is not known
    noteArrival({ slot, isThere, isUp: isThere && is.on === null, isAboard: slot.leftAt !== null, wall: wallClock.now(), dcs });
    if (isThere) slot.asked = null;
    if (is?.on == null) Object.assign(slot, { stoodAt: null, isJudged: false, isWrong: false, landedAt: null });
    const times = timesOf(windowsOf(store.world(), slot.ship), clock.now());
    if (is?.on) workDeck(slot, is, times);
    else if (is) fly(slot, is, times, shipUnit);
    else if (!slot.asked && dcs.canSend(slot) && wallClock.now() >= slot.notBefore && isPutDue(times)) put(slot, shipUnit);
    if (is && !is.on && clock.now() - slot.fuelAskedAt >= FUEL_MS) dcs.fuel([slot]);
  }

  return {
    tick() {
      if (!slots.length) return;
      const tracks = tracksNow();
      if (isSettled(tracks)) for (const slot of slots) work(slot, tracks);
    },
    onDeck(ship) {
      const slot = slots.find(s => s.ship === ship);
      const is = slot ? lookAt(slot, tracksNow()) : null;
      return is?.on ? [{ unit: is.unit, type: slot.type, ...is.on }] : [];
    },
    reset() { for (const slot of slots) Object.assign(slot, EMPTY); },
  };
}

module.exports = { createRescue };
