'use strict';

// What a session on a ship's Positions is shown of her (session-view.js; ADR 0220): the ship and her catapults, and the aircraft
// at her (flight/ship-aircraft/). Which ships: those of the hats' Facilities. No other session is shown any of it.
//   shipPlaces(world, hats, directory)         her places
//   shipAircraftShown(world, hats, directory)  her ACTIVE ship aircraft, each with its `mark` (flight/ship-aircraft/unlocated.js)
//   flightsAtShips(world, hats, directory)     the ids of the flights they fly as. A Position at the ship is shown such a flight
//                                              although it is no party of it: the handler works the jet, and its callsign is there

const { markOf } = require('../../flight/ship-aircraft/unlocated.js');
const { shipAircraftOf, flightOfShipAircraft } = require('../../flight/ship-aircraft/reads.js');

const shipsOf = (hats, directory) => [...new Set(hats.map(h => directory.facilityOf(h)).filter(Boolean))].flatMap(f => directory.shipsOfFacility(f));

const shipPlaces = (world, hats, directory) => shipsOf(hats, directory)
  .flatMap(ship => [ship, ...directory.catapultsOf(ship)]).map(id => world.places[id]).filter(Boolean);

const shipAircraftShown = (world, hats, directory) => shipsOf(hats, directory).flatMap(ship => shipAircraftOf(world, ship))
  .map(a => ({ ...a, mark: markOf(world, a) }));

const flightsAtShips = (world, hats, directory) => [...new Set(shipAircraftShown(world, hats, directory)
  .map(a => flightOfShipAircraft(world, a.id)?.id).filter(Boolean))];

module.exports = { shipPlaces, shipAircraftShown, flightsAtShips };
