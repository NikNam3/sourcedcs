'use strict';

// The side number of a jet nobody has told one (docs/adr/0231). Pure.
//   sideFor(world, aircraft, lookups)   the number on its nose, as the mission has it (flight-runtime/ships/nose-numbers.js); without one, or when another
//                                  jet there has it, that of the jet of the air wing its pilot took (facts/place/deck-jets.js); null: not known, or not yet

const { shipAircraftOf } = require('./reads.js');

function sideFor(world, aircraft, lookups) {
  const its = aircraft.unit === null ? null : lookups.unit(aircraft.unit);
  if (aircraft.unit === null || its?.isUnread) return null;
  const jets = world.places[aircraft.ship]?.facts.deckJets?.values.jets ?? {};
  const taken = Object.keys(jets).find(side => jets[side].state === 'OUT' && jets[side].unit === aircraft.unit) ?? null;
  const isFree = (side) => side !== null && !shipAircraftOf(world, aircraft.ship).some(a => a.side === side);
  return [its?.side ?? null, taken].find(isFree) ?? null;
}

module.exports = { sideFor };
