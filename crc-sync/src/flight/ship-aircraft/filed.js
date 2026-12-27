'use strict';

// A filed plan's flight that waits for its jet at a ship (ADR 0220). Pure.
//   isWaiting(world, flight)               filed, on the ground, on no track, and no ship aircraft flies as it
//   filedAs(world, callsign, ship, lookups)   such a flight with this callsign that a Position of the ship has, or null

const { callsignHolder } = require('../engine/callsigns.js');
const { isUp, shipAircraftOfFlight } = require('./reads.js');

const isWaiting = (world, f) => f.life.state === 'ACTIVE' && f.facts.plan.state === 'FILED' && !isUp(f) && !f.bindings?.track && shipAircraftOfFlight(world, f.id).length === 0;

function filedAs(world, callsign, ship, lookups) {
  const flight = world.flights[callsignHolder(world, callsign)], holder = flight?.facts.control.values.holder ?? null;
  return flight && holder !== null && lookups.shipsOf(holder).includes(ship) && isWaiting(world, flight) ? flight : null;
}

module.exports = { isWaiting, filedAs };
