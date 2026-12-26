'use strict';

// Reads of a ship in the world (state page: how the machines hang together). Pure; null, [] or false for a ship the world
// does not hold, never another ship.
//   windowsOf(world, ship)       her air plan's windows
//   openWindow(world, ship)      the one OPEN, or null (a CLOSING one starts nothing new)
//   runningWindow(world, ship)   the one OPEN or CLOSING, or null
//   isRecoveryNear(world, ship, now)   a window that lands runs, or starts within prepareMin
//   landingAreaOf(world, ship)   the landing area's state, or null
//   launchingCatapults(world, ship, lookups)   her catapults that may launch now
//   caseOf(world, ship, way)  1, 2 or 3: the recovery's Case, or with `launch` the launch's
//   deckIsOpen(world, ship, lookups)           jets may land or launch
//   holdsShip(world, ship)       the ship aircraft on their way down to her: she must sail straight on and her window stays until
//                                they are down (their fact `recovery`)

const { LIMITS, MINUTE_MS } = require('./limits.js');
const { isRunning, isAhead, lands } = require('./windows.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');

const factOf = (world, placeId, name) => (Object.hasOwn(world.places, placeId ?? '') ? world.places[placeId].facts[name] ?? null : null);

const windowsOf = (world, ship) => factOf(world, ship, 'airPlan')?.values.windows ?? [];
const openWindow = (world, ship) => windowsOf(world, ship).find(w => w.state === 'OPEN') ?? null;
const runningWindow = (world, ship) => windowsOf(world, ship).find(isRunning) ?? null;
const isRecoveryNear = (world, ship, now) => windowsOf(world, ship)
  .some(w => lands(w) && (isRunning(w) || (isAhead(w) && w.startAt - now <= LIMITS.prepareMin * MINUTE_MS)));
const landingAreaOf = (world, ship) => factOf(world, ship, 'landingArea')?.state ?? null;
const launchingCatapults = (world, ship, lookups) => lookups.catapultsOf(ship).filter(id => factOf(world, id, 'catapult')?.state === 'LAUNCHING');
function caseOf(world, ship, way = 'recovery') {
  const fact = factOf(world, ship, 'flyingCase');
  return way === 'launch' ? fact.values.launch : Number(fact.state.slice(-1));
}
const deckIsOpen = (world, ship, lookups) => landingAreaOf(world, ship) === 'READY' || launchingCatapults(world, ship, lookups).length > 0;

const holdsShip = (world, ship) => shipAircraftOf(world, ship).filter(a => a.facts.recovery.state === 'COMMENCED').map(a => a.id);

module.exports = { windowsOf, openWindow, runningWindow, isRecoveryNear, landingAreaOf, launchingCatapults, caseOf, deckIsOpen, holdsShip };
