'use strict';

// What happens to the ship aircraft (record.js) of a flight whose record ends or splits, as Derived (effects/index.js). Pure.
//   endOfFlight(world, flightId)         its flight is over: one in the air is over with it (GONE), so nothing holds the ship for
//                                        a jet that is not there; one on deck only loses its flight and its place on the
//                                        launch list, it may fly another
//   afterSplit(world, oldId, newId)      a formation member flies on its own again under a new record: its ship aircraft, linked
//                                        to the member's old record all along (reads.js), goes with it

const { input } = require('../effects/kit.js');
const { allOf, isOnDeck, shipAircraftOfFlight } = require('./reads.js');

const linkTo = (aircraft, flightId) => ({ link: { subjectId: aircraft.id, flightId } });

function endOfFlight(world, flightId) {
  return shipAircraftOfFlight(world, flightId).flatMap(a => (isOnDeck(world, a)
    ? [linkTo(a, null), ...(a.facts.launch.state === 'NONE' ? [] : [input(a.id, 'launch', 'leave')])]
    : [{ life: { subjectId: a.id, state: 'ENDED', reason: 'GONE' } }]));
}

const afterSplit = (world, oldId, newId) => allOf(world)
  .filter(a => a.life.state === 'ACTIVE' && a.flightId === oldId).map(a => linkTo(a, newId));

module.exports = { endOfFlight, afterSplit };
