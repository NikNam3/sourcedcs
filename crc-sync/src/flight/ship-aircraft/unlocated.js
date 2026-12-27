'use strict';

// Aircraft at a ship that nobody could tie to a contact (ADR 0220, amendment of 2026-12-27). Without a transponder, or on a wrong code, a
// visitor's flight has no track, so its ship aircraft has no DCS unit; the jet itself comes down as one nobody knows. Pure.
//   isUnlocated(world, aircraft)      in the air, its flight without a track: she waits for it and does not see it
//   isUnidentified(world, aircraft)   on its way back without a flight, while she waits for one she does not see
//   twinOf(world, jet, flightId)      the unlocated one of this flight that `jet` is: they are one aircraft (join.js); or null. A jet that has stood on
//                                     deck all the time is no visitor's
//   sameCallsign(world, lookups)      [{ jet, flightId }]: DCS calls the unidentified one what the unlocated one is called, and only one such each
//   comingDown(world, ship)           those on their way down that hold the ship. `doubt` counts the unidentified ones that have landed since an unlocated one
//                                     came down: so many of the unlocated ones are aboard already, which ones nobody knows
//   markOf(world, aircraft)           'UNIDENTIFIED' | 'MAYBE_ABOARD' | null, for her controllers (wire/ship-view.js)
// Only the ship's record learns which jet it is. The flight gets no track by it: on radar it stays unidentified until its code or a
// controller says so.

const { callsignOf } = require('../engine/callsigns.js');
const { allOf, shipAircraftOf, shipAircraftOfFlight, flightOfShipAircraft, isOnDeck } = require('./reads.js');

const isComing = (a) => a.facts.recovery.state === 'COMMENCED';
const isBack = (a) => a.facts.recovery.state !== 'NONE';
const doubtOf = (a) => a.facts.recovery.values.doubt;
const trackOf = (flight) => flight.bindings?.track ?? null;

const isLost = (world, a, flight) => a.unit === null && flight !== null && !isOnDeck(world, a);
function isUnlocated(world, a) {
  const flight = flightOfShipAircraft(world, a.id);
  return isLost(world, a, flight) && trackOf(flight) === null;
}
const unlocatedAt = (world, ship) => shipAircraftOf(world, ship).filter(a => isUnlocated(world, a));

const isUnidentified = (world, a) => a.life.state === 'ACTIVE' && a.unit !== null && a.flightId === null && isBack(a) && unlocatedAt(world, a.ship).length > 0;

function twinOf(world, jet, flightId) {
  const flight = world.flights[flightId];
  if (jet.unit === null || !flight || ![null, String(jet.unit)].includes(trackOf(flight))) return null;
  const lost = shipAircraftOfFlight(world, flightId).filter(a => a.id !== jet.id && a.ship === jet.ship && isLost(world, a, flight));
  return lost.length === 1 && (isBack(jet) || doubtOf(lost[0]) > 0) ? lost[0] : null;
}

function sameCallsign(world, lookups) {
  const unknown = allOf(world).filter(a => isUnidentified(world, a)).map(jet => ({ jet, callsign: callsignOf(lookups.unit(jet.unit)?.callsign) }));
  return unknown.filter(({ callsign }) => callsign !== null && unknown.filter(x => x.callsign === callsign).length === 1).flatMap(({ jet, callsign }) => {
    const its = unlocatedAt(world, jet.ship).find(a => flightOfShipAircraft(world, a.id).callsign === callsign);
    return its ? [{ jet, flightId: its.flightId }] : [];
  });
}

/** Fewest landings first: each unlocated one takes one of those since it came down, as long as there are any. */
function comingDown(world, ship) {
  const coming = shipAircraftOf(world, ship).filter(isComing);
  const aboard = new Set();
  for (const a of coming.filter(x => isUnlocated(world, x)).sort((x, y) => doubtOf(x) - doubtOf(y))) if (doubtOf(a) > aboard.size) aboard.add(a.id);
  return coming.filter(a => !aboard.has(a.id));
}

function markOf(world, a) {
  if (isUnidentified(world, a)) return 'UNIDENTIFIED';
  return doubtOf(a) > 0 && isUnlocated(world, a) ? 'MAYBE_ABOARD' : null;
}

module.exports = { unlocatedAt, isUnlocated, isUnidentified, twinOf, sameCallsign, comingDown, markOf };
