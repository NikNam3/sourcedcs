'use strict';

// What to try on a ship aircraft (candidates.js; the engine keeps what is allowed now): the flight it may be, its launch, its way back.

const { closed, open, otherThan } = require('./ship-words.js');
const { isTanker, tankersOf } = require('../ship/tankers.js');
const { twinOf } = require('../ship-aircraft/unlocated.js');
const { flightOfShipAircraft, shipAircraftOfFlight } = require('../ship-aircraft/reads.js');

/** The flights her Positions have that no ship aircraft flies as, or only this one unseen, the one DCS calls it by first: a hint, never a tie. */
function callsignsFor(world, aircraft, lookups) {
  const named = (aircraft.unit === null ? null : lookups.unit(aircraft.unit))?.callsign?.toUpperCase();
  const isHers = ({ holder }) => holder !== null && lookups.shipsOf(holder).includes(aircraft.ship);
  return Object.values(world.flights)
    .filter(f => f.life.state === 'ACTIVE' && (f.callsign === named || isHers(f.facts.control.values)) 
      && (shipAircraftOfFlight(world, f.id).length === 0 || twinOf(world, aircraft, f.id) !== null))
    .map(f => f.callsign).sort((a, b) => Number(b === named) - Number(a === named) || a.localeCompare(b));
}

function linkWords(world, aircraft, lookups) {
  const free = callsignsFor(world, aircraft, lookups);
  const other = free[0] ?? Object.values(world.flights).find(f => f.life.state === 'ACTIVE' && f.id !== aircraft.flightId)?.callsign;
  return [...(flightOfShipAircraft(world, aircraft.id) ? closed('X LINK') : closed(...free.map(c => `LINK ${c}`))),
    ...(other ? [open('LINK ', other)] : []), open('SIDE ', aircraft.side === '999' ? '998' : '999'), ...(flightOfShipAircraft(world, aircraft.id) ? [open('CS ', 'NOBODY99')] : [])];
}

/** The minute after next: an approach time that has not passed. */
const soonMinute = (now) => String(Math.floor(now / 60_000 + 2) % 60).padStart(2, '0');

/** @param {object} world @param {object} aircraft the ship aircraft @param {{ now, lookups }} ctx @returns {object[]} Candidate[] */
function shipAircraftWords(world, aircraft, { now, lookups }) {
  const { launch: { values: out }, recovery: { values: back } } = aircraft.facts;
  const sample = back.fuelLb === 5000 ? '5.1' : '5.0';
  return [...closed('LIST'), open('EVT ', otherThan(out.event, 1)), open('ORD ', otherThan(out.order, 1)),
    ...closed(...lookups.catapultsOf(aircraft.ship).map(id => `CAT ${id.slice(id.indexOf('/CAT') + 4)}`), 'UP', 'TAXI', 'HOLD', 'X HOLD', 'DOWN', 'X LIST', 'POPEYE', 'ONTOP', 'KILO',
      'CKIN'), open('CKIN ', sample), open('FUEL ', sample), ...closed('SWEET'), open('EAT ', soonMinute(now)),
    ...closed('ESTB', 'COMM', 'X COMM', 'WO', 'SPIN', 'ZONE', 'HOOKUP', 'HOOKDN', 'AGAIN', 'X AGAIN', 'BINGO', ...(isTanker(aircraft) ? ['SOUR'] : [])),
    ...linkWords(world, aircraft, lookups)];
}

/** The tankers of the ships `hat` works, for a flight: it is sent to one, or one to it. */
function tankerWords(world, hat, lookups) {
  const callsigns = lookups.shipsOf(hat).flatMap(ship => tankersOf(world, ship)).map(a => flightOfShipAircraft(world, a.id)?.callsign).filter(Boolean);
  return callsigns.length === 0 ? [] : closed(...callsigns.map(c => `TKR ${c}`), ...callsigns.map(c => `HAWK ${c}`), 'X TKR');
}

module.exports = { shipAircraftWords, tankerWords };
