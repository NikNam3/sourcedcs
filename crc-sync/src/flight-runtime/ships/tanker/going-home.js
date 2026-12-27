'use strict';

// When the tanker goes home (docs/adr/0225): the last to land. Pure.
//   goesHome({ world, ship, aircraft, fuelLb, now }) -> boolean
//     - it has no more fuel than the way home needs
//     - its recovery runs, nobody else waits or comes down, and no more than homeMin are left: DCS needs 19 minutes to bring it down
//     - its recovery is over, or BRIDGE has taken it out, and no other one needs it (on-deck.js would have given it that one)
// One without a record (a controller has dropped it) goes home by its fuel alone.

const { shipAircraftOf } = require('../../../flight/ship-aircraft/reads.js');
const { isTanker, tankersDue, tankersOf, openTankings } = require('../../../flight/ship/tankers.js');
const { isRunning, endOf } = require('../../../flight/ship/windows.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { isLow } = require('../../../ship/tanker/give.js');

const HOME_MIN = 20;

function goesHome({ world, ship, aircraft, fuelLb, now }) {
  if (fuelLb !== null && isLow(fuelLb)) return true;
  if (!aircraft) return false;
  const { window: id } = aircraft.facts.tanker.values;
  if (openTankings(world, aircraft.flightId).length > 0) return false;
  const its = tankersDue(world, ship).find(d => d.window.id === id)?.window ?? null;
  if (!its) return true;
  const first = tankersOf(world, ship).filter(a => a.facts.tanker.values.window === id && a.facts.launch.values.offAt !== null).slice(0, its.tankers);
  if (!first.some(a => a.id === aircraft.id)) return true;
  const isNeeded = shipAircraftOf(world, ship).some(a => !isTanker(a) && a.facts.recovery.state !== 'NONE');
  return isRunning(its) && !isNeeded && endOf(its) - now <= HOME_MIN * MINUTE_MS;
}

module.exports = { goesHome };
