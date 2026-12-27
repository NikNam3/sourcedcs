'use strict';

// What a session on a ship's Positions is shown of her (session-view.js; ADR 0220): the ship and her catapults, and the aircraft
// at her (flight/ship-aircraft/). Which ships: those of the hats' Facilities. A Position whose airspace a ship's own area lies in
// (FACSFAC) is shown the ship and her plan, nothing of her aircraft and catapults. No other session is shown any of it.
//   shipsAround(hats, directory, ownersOf)     those ships; `ownersOf(airspaceId)` the Positions an area belongs to
//   shipPlaces(world, hats, directory, lookups)   her places, the ship with her `numbers` (flight/ship/numbers.js)
//                                              her `steering` (ships/steering/index.js viewOf; null: nobody steers her) and her
//                                              `tankers` (ships/tanker/index.js viewOf; null: she has none)
//   shipAircraftShown(world, hats, directory)  her ACTIVE ship aircraft, each with its `mark` (flight/ship-aircraft/mark.js)
//   flightsAtShips(world, hats, directory)     the ids of the flights they fly as. A Position at the ship is shown such a flight
//                                              although it is no party of it: the handler works the jet, and its callsign is there

const { numbersOf } = require('../../flight/ship/numbers.js');
const { markOf } = require('../../flight/ship-aircraft/mark.js');
const { shipAircraftOf, flightOfShipAircraft } = require('../../flight/ship-aircraft/reads.js');

const shipsOf = (hats, directory) => [...new Set(hats.map(h => directory.facilityOf(h)).filter(Boolean))].flatMap(f => directory.shipsOfFacility(f));

const shipsAround = (hats, directory, ownersOf) => directory.shipIds().filter(ship => !shipsOf(hats, directory).includes(ship)
  && (directory.shipAreaOf(ship)?.within ?? []).some(id => ownersOf(id).some(p => hats.includes(p))));

const shipPlaces = (world, hats, directory, lookups) => [...shipsOf(hats, directory).flatMap(ship => [ship, ...directory.catapultsOf(ship)]), ...shipsAround(hats, directory, lookups.ownersOf)]
  .map(id => world.places[id]).filter(Boolean)
  .map(p => (p.placeKind === 'ship' ? { ...p, numbers: numbersOf(world, p.id, lookups, directory.deckOf(p.id).landingAreaDeg), steering: lookups.shipSteering(p.id), tankers: lookups.shipTankers(p.id) } : p));

const shipAircraftShown = (world, hats, directory) => shipsOf(hats, directory).flatMap(ship => shipAircraftOf(world, ship))
  .map(a => ({ ...a, mark: markOf(world, a) }));

const flightsAtShips = (world, hats, directory) => [...new Set(shipAircraftShown(world, hats, directory)
  .map(a => flightOfShipAircraft(world, a.id)?.id).filter(Boolean))];

module.exports = { shipsOf, shipsAround, shipPlaces, shipAircraftShown, flightsAtShips };
