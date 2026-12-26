'use strict';

// Reads of a ship in the world (state page: how the machines hang together). Pure; null, [] or false for a ship the world
// does not hold, never another ship.
//   windowsOf(world, ship)       her air plan's windows
//   openWindow(world, ship)      the one OPEN, or null (a CLOSING one starts nothing new)
//   runningWindow(world, ship)   the one OPEN or CLOSING, or null
//   isRecoveryNear(world, ship, now)   a window that lands runs, or starts within prepareMin
//   landingAreaOf(world, ship)   the landing area's state, or null
//   launchingCatapults(world, ship, lookups)   her catapults that may launch now
//   deckIsOpen(world, ship, lookups)           jets may land or launch
//   holdsShip(world, ship)       the flights on their way down to her: she must sail straight on and her window stays until
//                                they are down (a flight's fact `recovery`, carrier backend 2; a flight without it holds nothing)

const { LIMITS, MINUTE_MS } = require('./limits.js');
const { isRunning, isAhead, lands } = require('./windows.js');

const ON_THE_WAY_DOWN = Object.freeze(['COMMENCED', 'GOING_AROUND']);

const factOf = (world, placeId, name) => (Object.hasOwn(world.places, placeId ?? '') ? world.places[placeId].facts[name] ?? null : null);

const windowsOf = (world, ship) => factOf(world, ship, 'airPlan')?.values.windows ?? [];
const openWindow = (world, ship) => windowsOf(world, ship).find(w => w.state === 'OPEN') ?? null;
const runningWindow = (world, ship) => windowsOf(world, ship).find(isRunning) ?? null;
const isRecoveryNear = (world, ship, now) => windowsOf(world, ship)
  .some(w => lands(w) && (isRunning(w) || (isAhead(w) && w.startAt - now <= LIMITS.prepareMin * MINUTE_MS)));
const landingAreaOf = (world, ship) => factOf(world, ship, 'landingArea')?.state ?? null;
const launchingCatapults = (world, ship, lookups) => lookups.catapultsOf(ship).filter(id => factOf(world, id, 'catapult')?.state === 'LAUNCHING');
const deckIsOpen = (world, ship, lookups) => landingAreaOf(world, ship) === 'READY' || launchingCatapults(world, ship, lookups).length > 0;

function holdsShip(world, ship) {
  return Object.values(world.flights)
    .filter(f => f.life.state === 'ACTIVE' && ON_THE_WAY_DOWN.includes(f.facts.recovery?.state) && f.facts.recovery.values.ship === ship)
    .map(f => f.id);
}

module.exports = { windowsOf, openWindow, runningWindow, isRecoveryNear, landingAreaOf, launchingCatapults, deckIsOpen, holdsShip };
