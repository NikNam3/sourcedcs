'use strict';

// Every recovery tanker a facility file names (facility/schema-ship-tanker.js), and what crc-sync remembers of each between two seconds. What
// controllers know is on the records, never here: after a restart all of this is empty, and the tanker is known again by its DCS name.
//   slotsOf(directory) -> Slot[]
//   seen({ slot, tracks, world }) -> { track, aircraft }     its unit in the picture and its record, null without one. A unit that has just gone still
//                              has its record for some seconds: the place is not free yet
//   hasLanded(world, unit)     it has been up and is aboard again: it does not go twice

const { allOf, shipAircraftOfFlight } = require('../../../flight/ship-aircraft/reads.js');
const { isTanker } = require('../../../flight/ship/tankers.js');
const { unitOfFlight } = require('../../../flight/ship-aircraft/visitor.js');
//   unitOf(world, flightId) · flightIdOf(world, unit)     which DCS unit flies as which flight: by its track, or by its ship aircraft, for a jet at the
//                              ship is known also without its beacon code; null when it is not known

const nameOf = (ship, side) => `CRCTKR-${ship}-${side}`;

const EMPTY = Object.freeze({
  asked: null,      // { at, window }: it is to appear on deck
  tries: 0, notBefore: -Infinity, why: null, // how often it did not, when again, and DCS's reason
  isOpen: false,    // one of its orders has no answer yet
  strangerAt: null, // since when it is there without a record
  hasStood: false,  // it has been seen on deck and has not flown since
  startedAt: null, landedAt: null, leftAt: null, removedAt: null, homeAt: null,
  way: null, plan: null, wayAt: -Infinity, speedKt: null, speedAt: -Infinity, retryAt: -Infinity, pastHawk: null,
  fuel: null, fuelAskedAt: -Infinity, // { lb, at }
});

const freshSlot = (fixed) => ({ ...fixed, ...EMPTY, hose: new Map() }); // hose: DCS unit -> { at, beforeLb }

function slotsOf(directory) {
  return directory.shipIds().flatMap((ship) => {
    const tanker = directory.tankerOf(ship);
    return tanker?.orders ? tanker.aircraft.map(one => freshSlot({ ship, type: tanker.type, ...one, name: nameOf(ship, one.side) })) : [];
  });
}

/** Everything remembered is of another mission. */
const forget = (slot) => { Object.assign(slot, EMPTY); slot.hose.clear(); };

function seen({ slot, tracks, world }) {
  const track = tracks.find(t => t.name === `${slot.name}-1`) ?? null;
  const isIts = track ? (a) => a.unit === Number(track.id) : (a) => a.ship === slot.ship && a.side === slot.side && isTanker(a);
  return { track, aircraft: allOf(world).find(a => a.life.state === 'ACTIVE' && isIts(a)) ?? null };
}

const hasLanded = (world, unit) => allOf(world).some(a => a.unit === unit && a.life.state === 'ENDED' && a.life.reason === 'ABOARD');

function unitOf(world, flightId) {
  const flight = world.flights[flightId];
  if (!flight) return null;
  const its = shipAircraftOfFlight(world, flightId);
  return unitOfFlight(flight) ?? (its.length === 1 ? its[0].unit : null);
}

function flightIdOf(world, unit) {
  const flight = Object.values(world.flights).find(f => f.life.state === 'ACTIVE' && unitOfFlight(f) === unit);
  return flight?.id ?? allOf(world).find(a => a.life.state === 'ACTIVE' && a.unit === unit)?.flightId ?? null;
}

module.exports = { slotsOf, forget, seen, hasLanded, unitOf, flightIdOf };
