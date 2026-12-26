'use strict';

// What happens to the ship aircraft (record.js) of a flight whose record ends or splits, as Derived (effects/index.js). Pure.
//   endOfFlight(world, flightId)         its flight is over: one in the air is over with it (GONE), so nothing holds the ship for
//                                        a jet that is not there; one on deck only loses its flight, it may fly another
//   afterSplit(world, oldId, newId)      a formation member flies on its own again under a new record: its ship aircraft, linked
//                                        to the member's old record all along (reads.js), goes with it

const { allOf, shipAircraftOfFlight } = require('./reads.js');

const IN_THE_AIR = Object.freeze(['AIRBORNE', 'CLEARED_TO_LAND']);

const linkTo = (aircraft, flightId) => ({ link: { subjectId: aircraft.id, flightId } });

function endOfFlight(world, flightId) {
  const isUp = IN_THE_AIR.includes(world.flights[flightId]?.facts.surface?.state);
  return shipAircraftOfFlight(world, flightId)
    .map(a => (isUp ? { life: { subjectId: a.id, state: 'ENDED', reason: 'GONE' } } : linkTo(a, null)));
}

const afterSplit = (world, oldId, newId) => allOf(world)
  .filter(a => a.life.state === 'ACTIVE' && a.flightId === oldId).map(a => linkTo(a, newId));

module.exports = { endOfFlight, afterSplit };
