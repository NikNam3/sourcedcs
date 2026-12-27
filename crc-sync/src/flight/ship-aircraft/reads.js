'use strict';

// Reads of the ship aircraft in the world (record.js). Pure; a world made without any has none.
//   allOf(world)                        every one, ENDED ones too
//   shipAircraftOf(world, ship)         the ACTIVE ones at the ship, in id order
//   flightOfShipAircraft(world, id)     the ACTIVE flight it flies as, or null. In a formation that is the lead's: a member's own
//                                       record ended when it joined and names its lead (2-1-13; effects/rows-relations.js), and
//                                       the ship aircraft stays linked to its own, so a split finds it again
//   shipAircraftOfFlight(world, flightId)   the ACTIVE ones that fly as this flight, a formation's all with the lead
//   isUp(flight)                        the flight is in the air
//   isOnDeck(world, aircraft)           it stands on her deck: on the launch list, or not launched, not on its way back and its flight
//                                       (if it has one) on the ground. `surface` is one for several aircraft: of two on one flight, the first
//                                       off the deck has `offAt`, and the other stands there until it has its own
//   takenBy(world, aircraft)            the other ACTIVE one with its DCS unit, or with its side number at the same ship, or null

const { compareIds } = require('../requests.js');

const NONE = Object.freeze({});
const byId = (a, b) => compareIds(a.id, b.id);
const isActive = (record) => record?.life.state === 'ACTIVE';

const allOf = (world) => Object.values(world.shipAircraft ?? NONE);
const activeOnes = (world, pick) => allOf(world).filter(a => isActive(a) && pick(a)).sort(byId);

const shipAircraftOf = (world, ship) => activeOnes(world, a => a.ship === ship);

/** The flight `id` stands for now: itself while ACTIVE, else the lead it joined, and so on; null when it is over. */
function flying(world, id) {
  const seen = new Set();
  for (let at = id; typeof at === 'string' && !seen.has(at); at = world.flights[at]?.life.lead) {
    seen.add(at);
    if (isActive(world.flights[at])) return world.flights[at];
  }
  return null;
}

const flightOfShipAircraft = (world, id) => flying(world, world.shipAircraft?.[id]?.flightId ?? null);
const shipAircraftOfFlight = (world, flightId) => activeOnes(world, a => flying(world, a.flightId)?.id === flightId);

const isUp = (flight) => ['AIRBORNE', 'CLEARED_TO_LAND'].includes(flight?.facts.surface.state);

/** Whether its flight being in the air says that it is. A member of a formation flew when it joined, or it did not. */
function isUpWithFlight(world, { id, flightId }) {
  const [own, flight] = [world.flights[flightId], flightOfShipAircraft(world, id)];
  if (!isUp(flight)) return false;
  return own === flight ? shipAircraftOfFlight(world, flight.id).every(a => a.facts.launch.values.offAt === null) : isUp(own);
}

function isOnDeck(world, aircraft) {
  const { launch, recovery } = aircraft.facts;
  if (['LISTED', 'UP_AND_READY'].includes(launch.state)) return true;
  return launch.state === 'NONE' && launch.values.offAt === null && recovery.state === 'NONE' && !isUpWithFlight(world, aircraft);
}

const takenBy = (world, { id, ship, side, unit }) => activeOnes(world, a => a.id !== id
  && ((unit !== null && a.unit === unit) || (side !== null && a.ship === ship && a.side === side)))[0] ?? null;

module.exports = { allOf, shipAircraftOf, flightOfShipAircraft, shipAircraftOfFlight, isUp, isOnDeck, takenBy };
