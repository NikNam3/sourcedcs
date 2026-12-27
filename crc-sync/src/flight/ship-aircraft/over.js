'use strict';

// A ship aircraft that is over, as Derived (effects/index.js): its life, the Delta it was the last to need a time for, who was sent to it when it is a tanker, and the pattern of its flight when it was the last of that
// flight on its way down (effect 44 says the same for one that goes on). Pure. `leaveIfLast` is for both.
// `leftOnDeck`: the flight has gone with the ones that end, and those that still stand on deck are not of it any more; one on the
// launch list then gets a flight of its own (link-due.js).

const { input } = require('../effects/kit.js');
const { endsDelta } = require('../ship/waiting.js');
const { isTanker, openTankings, endTankings } = require('../ship/tankers.js');
const { isOnDeck, isUp, flightOfShipAircraft, shipAircraftOfFlight } = require('./reads.js');

/** The flight leaves the pattern, unless another of its aircraft is still COMMENCED. */
function leaveIfLast(world, id) {
  const flight = flightOfShipAircraft(world, id);
  if (!flight || flight.facts.pattern.state === 'NONE') return [];
  const isLast = shipAircraftOfFlight(world, flight.id).every(a => a.id === id || a.facts.recovery.state !== 'COMMENCED');
  return isLast ? [input(flight.id, 'pattern', 'leave')] : [];
}

const over = (world, aircraft, reason) => [...(aircraft.facts.recovery.state === 'COMMENCED' ? leaveIfLast(world, aircraft.id) : []),
  { life: { subjectId: aircraft.id, state: 'ENDED', reason } }, ...endsDelta(world, [aircraft.id]),
  ...(isTanker(aircraft) ? endTankings(openTankings(world, flightOfShipAircraft(world, aircraft.id)?.id ?? null)) : [])];

/** @param {string[]} ending the ids of those that end now, all of one flight */
function leftOnDeck(world, ending) {
  const flight = flightOfShipAircraft(world, ending[0]);
  if (!isUp(flight)) return [];
  const others = shipAircraftOfFlight(world, flight.id).filter(a => !ending.includes(a.id));
  return others.every(a => isOnDeck(world, a)) ? others.map(a => ({ link: { subjectId: a.id, flightId: null } })) : [];
}

module.exports = { over, leaveIfLast, leftOnDeck };
