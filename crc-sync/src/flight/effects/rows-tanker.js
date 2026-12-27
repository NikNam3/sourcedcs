'use strict';

// Effect rows of the recovery tanker (state page machine T; ADR 0225). When the tanker is gone, or its flight or the jet's ends:
// ship-aircraft/over.js and the relation's own onFlightEnded.
//   52  DEPARTURE says it is SOUR: nobody is on the way to it any more
//   53  a jet is sent to another tanker: the first is not its tanker any more
//   54  the jet has landed, to stay or to go again: it needs none
//   55  one on deck becomes the tanker of a recovery: it stands on the launch list like every other

const { factChange, relationChange, partyWith, input, row } = require('./kit.js');
const { flightOfShipAircraft, isOnDeck } = require('../ship-aircraft/reads.js');
const { openTankings, endTankings } = require('../ship/tankers.js');

const isReceiver = (flightId) => (r) => partyWith(r, 'receiver').flightId === flightId;

module.exports = [
  row('52', 'CV NATOPS 6.10', (c, world) => {
    const flight = factChange(c, 'tanker', ['sour']) ? flightOfShipAircraft(world, c.subjectId) : null;
    return flight ? endTankings(openTankings(world, flight.id)) : [];
  }),
  row('53', 'local', (c, world) => (relationChange(c, 'tanking', ['send'])
    ? endTankings(openTankings(world, c.subjectId).filter(r => r.id !== c.to.id && isReceiver(c.subjectId)(r))) : [])),
  row('54', 'local', (c, world) => (factChange(c, 'surface', ['landed']) ? endTankings(openTankings(world, c.subjectId).filter(isReceiver(c.subjectId))) : [])),
  row('55', 'local', (c, world) => {
    const its = factChange(c, 'tanker', ['assign']) ? world.shipAircraft[c.subjectId] : null;
    return its && its.facts.launch.state === 'NONE' && isOnDeck(world, its) ? [input(its.id, 'launch', 'list')] : [];
  }),
];
