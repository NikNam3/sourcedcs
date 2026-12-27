'use strict';

// When the tanker goes home (docs/adr/0225): the last to land. Pure.
//   goesHome({ world, ship, aircraft, fuelLb, now }) -> boolean
//     - it has no more fuel than the way home needs
//     - its recovery runs, nobody else waits or comes down, and no more than homeMin are left (DCS needs 19 minutes to bring it down): at once when
//       somebody has landed and none of hers is up, else at restMin. A usual recovery is homeMin long: without that it would leave as it opens
//     - its recovery is over, or BRIDGE has taken it out, and no other one needs it (on-deck.js would have given it that one)
// One without a record (a controller has dropped it) goes home: nobody can use it or send it anywhere.

const { allOf, shipAircraftOf, isOnDeck } = require('../../../flight/ship-aircraft/reads.js');
const { isTanker, tankersDue, tankersOf, openTankings } = require('../../../flight/ship/tankers.js');
const { isRunning, endOf } = require('../../../flight/ship/windows.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { isLow } = require('../../../ship/tanker/give.js');

const HOME_MIN = 20;
const REST_MIN = 10;

function goesHome({ world, ship, aircraft, fuelLb, now }) {
  if (fuelLb !== null && isLow(fuelLb)) return true;
  if (!aircraft) return true;
  const { window: id } = aircraft.facts.tanker.values;
  if (openTankings(world, aircraft.flightId).length > 0) return false;
  const its = tankersDue(world, ship).find(d => d.window.id === id)?.window ?? null;
  if (!its) return true;
  const first = tankersOf(world, ship).filter(a => a.facts.tanker.values.window === id && a.facts.launch.values.offAt !== null).slice(0, its.tankers);
  if (!first.some(a => a.id === aircraft.id)) return true;
  const jets = shipAircraftOf(world, ship).filter(a => !isTanker(a));
  if (!isRunning(its) || jets.some(a => a.facts.recovery.state !== 'NONE')) return false;
  const hasLanded = allOf(world).some(a => a.ship === ship && !isTanker(a) && a.life.state === 'ENDED' && a.life.reason === 'ABOARD');
  const isDone = hasLanded && jets.every(a => isOnDeck(world, a));
  return endOf(its) - now <= (isDone ? HOME_MIN : REST_MIN) * MINUTE_MS;
}

module.exports = { goesHome };
