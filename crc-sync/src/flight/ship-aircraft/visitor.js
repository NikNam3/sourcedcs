'use strict';

// A flight comes to a ship, and goes (ADR 0220), as Derived (effects/index.js). Pure.
//   arrives(world, flightId, ctx)   a Position that works exactly one ship has the flight, in the air, and no ship aircraft flies as
//                                   it: a visitor. It gets one, or the one that stands there without a flight and is its DCS unit
//   leaves(world, flightId, ctx)    nobody at its ship has it any more: what was under way with her is over. One she never launched
//                                   is no longer hers (LEFT), nor is one another ship has now; one she launched comes home later. Those on deck stay as they are
// Both are asked when the flight's control has moved (effects/rows-ship-aircraft.js) or its record was made (engine/create.js), so
// one a controller has dropped is not made again.

const { input } = require('../effects/kit.js');
const { allOf, isOnDeck, isUp, shipAircraftOfFlight } = require('./reads.js');

/** The DCS unit a flight's track is, or null (a simulated aircraft's track is none). */
function unitOfFlight(flight) {
  const track = flight.bindings?.track;
  return /^[1-9]\d*$/.test(track ?? '') ? Number(track) : null;
}

const holderOf = (flight) => flight.facts.control.values.holder;
const shipsOfHolder = (flight, lookups) => (holderOf(flight) === null ? [] : lookups.shipsOf(holderOf(flight)));

function arrives(world, flightId, { lookups }) {
  const flight = world.flights[flightId];
  const ships = shipsOfHolder(flight, lookups);
  if (ships.length !== 1 || !isUp(flight) || shipAircraftOfFlight(world, flightId).some(a => a.ship === ships[0])) return [];
  const unit = unitOfFlight(flight);
  const known = unit === null ? undefined : allOf(world).find(a => a.life.state === 'ACTIVE' && a.unit === unit);
  if (known && known.ship === ships[0] && known.flightId === null) return [{ link: { subjectId: known.id, flightId } }];
  return [{ aircraft: { ship: ships[0], type: flight.aircraft.type, unit: known && known.flightId !== flightId ? null : unit, flightId } }];
}

function leaves(world, flightId, { lookups }) {
  const ships = shipsOfHolder(world.flights[flightId], lookups);
  return shipAircraftOfFlight(world, flightId).filter(a => !ships.includes(a.ship) && !isOnDeck(world, a)).flatMap((a) => {
    if (a.facts.launch.values.offAt === null || ships.length > 0) return [{ life: { subjectId: a.id, state: 'ENDED', reason: 'LEFT' } }];
    return [...(a.facts.launch.state !== 'NONE' ? [input(a.id, 'launch', 'leave')] : []),
      ...(a.facts.recovery.state !== 'NONE' ? [input(a.id, 'recovery', 'over')] : [])];
  });
}

module.exports = { unitOfFlight, arrives, leaves };
