'use strict';

// Players' jets that stand still where they have to move (docs/adr/0239): with nobody at HANDLER they are warned after 10 and 14 minutes and removed after 15, so that one who went
// for a coffee does not close the deck. One HANDLER wants gone (the fact deckFirst, `remove`) is warned at once and removed a minute later, wherever he stands on deck. Only on ships whose file names deck teams. The rules are flight/ship/deck/crew/{pilot,waits-for}.js's; here is who, and what DCS is told.
//   tick()    once a second, after the deck · reset()  another mission
// DCS removes only what it has itself as a player's aircraft that stands on something: a jet that began to roll or took off meanwhile stays. Warned is who DCS says has seen it.

const R = require('../../../flight/ship/deck/room.js');
const P = require('../../../flight/ship/deck/crew/pilot.js');
const { waitsFor } = require('../../../flight/ship/deck/crew/waits-for.js');
const { deckUse } = require('../../../flight/ship/deck-use.js');
const { ROLES } = require('../../../facility/roles.js');
const { text, number } = require('../../../traffic/dcs-lua.js');

const SHOWN_S = 20, AGAIN_MS = 20_000, SLOW_MS = 1, BY_HAND_MS = 60_000;
const HEAD = (name) => `local function no(w) return net.lua2json({ok=false,why=w}) end local u=Unit.getByName(${text(name)}) if not u or not u:isExist() then return no("GONE") end if not u:getPlayerName() then return no("NO_PLAYER") end\n`;
const warnLua = (name, leftMin) => `-- deck warn${'\n'}${HEAD(name)}trigger.action.outTextForUnit(u:getID(),${text(`Move your aircraft, or it is removed in ${leftMin} minute${leftMin === 1 ? '' : 's'}.`)},${number(SHOWN_S, 0)}) return net.lua2json({ok=true})`;
const removeLua = (name, shipMs) => `-- deck remove${'\n'}${HEAD(name)}if u:inAir() then return no("IN_AIR") end local v=u:getVelocity() local s=Unit.getByName(${text(shipMs)}) if not s then return no("NO_SHIP") end local w=s:getVelocity()
if math.sqrt((v.x-w.x)^2+(v.z-w.z)^2)>${SLOW_MS} then return no("ROLLS") end u:destroy() return net.lua2json({ok=true})`;

/** @param {{ directory, store, ships: { jetsOf, unitNameOf, isFresh }, trackStore: { get?(id), getAll(), clears }, lookupsFor(world), staffed(pos): boolean, orders: { canAsk, ask }, clock, wallClock, log }} d */
function createLeftStanding({ directory, store, ships, trackStore, lookupsFor, staffed, orders, clock, wallClock, log }) {
  const all = directory.shipIds().filter(ship => directory.deckPlanOf(ship)?.orders && directory.deckPlanOf(ship).teams);
  let pilots = new Map(), clears = trackStore.clears, turn = {}; // unit -> { pilot, askedAt, toldAt: when he was warned because HANDLER wants him gone }

  const nameOf = (unit) => trackStore.getAll().find(t => Number(t.id) === unit)?.name ?? null;

  function tell(ship, unit, its, due, at, told = () => { its.pilot = P.warn(its.pilot, due.leftMin, at); }) {
    const name = nameOf(unit), her = ships.unitNameOf(ship);
    if (!name || !her || at - its.askedAt < AGAIN_MS || !orders.canAsk()) return;
    its.askedAt = at;
    const mine = turn, isRemoval = due.what === 'REMOVE';
    orders.ask(`${isRemoval ? 'remove' : 'warn'} ${name}`, isRemoval ? removeLua(name, her) : warnLua(name, due.leftMin), (ok, answer) => {
      if (mine !== turn || pilots.get(unit) !== its) return;
      if (ok && !isRemoval) told();
      if (ok && isRemoval) log.info?.('a player\'s jet that stood in the way was removed', { ship, unit });
    });
  }

  /** HANDLER said so: warned first, and a minute after he was, he goes. */
  function byHand(ship, unit, its, at) {
    if (its.toldAt === null) tell(ship, unit, its, { what: 'WARN', leftMin: 1 }, at, () => { its.toldAt = at; });
    else if (at - its.toldAt >= BY_HAND_MS) tell(ship, unit, its, { what: 'REMOVE' }, at);
  }

  function tickOne(ship, at, next) {
    const world = store.world(), lookups = lookupsFor(world), deck = R.deckOf(world, ship, lookups);
    if (!ships.isFresh(ship) || !deck?.teams) return;
    const hasHandler = directory.positionsWithRole(ROLES.CV_HANDLER).some(p => lookups.shipsOf(p).includes(ship) && staffed(p)), use = deckUse(world, ship, lookups), hers = ships.jetsOf(ship).filter(j => j.phase === 'DECK');
    for (const u of deck.units) {
      if (!hers.some(j => j.unit === u.unit)) continue; // no pilot's
      const its = pilots.get(u.unit) ?? { pilot: null, askedAt: -Infinity, toldAt: null }, where = waitsFor(world, ship, deck, use, u, clock.now()); // the deck goes by mission time, his limits by real time
      its.pilot = P.follow(its.pilot, { f: u.f, r: u.r, kt: 0, isAirborne: false, isInWires: false, catapult: null }, at, where.isHeld);
      if (!(where.isTold || where.isInWay)) its.pilot = P.rests(its.pilot, at);
      next.set(u.unit, its);
      if (deck.asked.remove[u.unit] !== undefined) { byHand(ship, u.unit, its, at); continue; }
      its.toldAt = null;
      const due = P.dueOf(its.pilot, { ...where, hasHandler }, at);
      if (due && due.what !== 'GIVE_UP') tell(ship, u.unit, its, due, at); // given up he is by his guide's own limit (flows.json)
    }
  }

  return {
    tick() {
      if (trackStore.clears !== clears) { clears = trackStore.clears; pilots = new Map(); turn = {}; }
      const next = new Map(), at = wallClock.now();
      for (const ship of all) tickOne(ship, at, next);
      pilots = next;
    },
    reset() { pilots = new Map(); turn = {}; },
  };
}

module.exports = { createLeftStanding, warnLua, removeLua };
