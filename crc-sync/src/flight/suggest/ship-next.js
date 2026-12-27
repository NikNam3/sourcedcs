'use strict';

// The next word in the line of each jet that leaves a ship (docs/adr/0220), for DEPARTURE to say with one press: what the pilot reports next, then who gets
// the flight. A proposal: nothing is done until a controller says it. Each is tried on the engine as every word offered is (index.js). Pure.
//   nextOut(world, ship, ctx) -> { aircraft id: { on, word, isAsked } }    ctx { now, lookups }
//   askedOf(world, flight)   the Position it is offered or agreed to and that does not have it yet, or null
//        on       the ship aircraft or the flight the word is for, said by the Position that has the flight
//        word     KILO, ONTOP of one in cloud that has its level; from KILO on the one Position whose airspace is next, or DUE of a
//                 military one when nobody works there
//        isAsked  it is said already and they do not have the flight yet
// None for a tanker, for one that proceeds with due regard, for one nobody at the ship has, and where more than one could take it.

const { dryRun } = require('./index.js');
const { typedName } = require('../grammar/index.js');
const { isOpen } = require('../requests.js');
const { destinationFieldOf } = require('../world-reads.js');
const { popeyeLevels } = require('../ship/proposals.js');
const { isTanker } = require('../ship/tankers.js');
const { flightOfShipAircraft, shipAircraftOf } = require('../ship-aircraft/reads.js');

const REPORTS = Object.freeze(['KILO', 'ONTOP']);

/** The Position the flight is offered or agreed to and does not have yet, or null. */
function askedOf(world, { id, facts: { control } }) {
  const offer = Object.values(world.requests).find(r => r.subjectId === id && r.fact === 'control' && isOpen(r));
  return control.values.receiving?.position ?? offer?.to ?? null;
}

/** The word that gives the flight away from the ship, or null. */
function awayWord(world, ship, flight, holder, { now, lookups }) {
  const ahead = [...new Set(lookups.routes(holder, flight.id, destinationFieldOf(world, flight.id, lookups)).map(r => r.to))].filter(to => to && !lookups.shipsOf(to).includes(ship));
  const there = ahead.filter(to => lookups.staffed(to));
  if (there.length === 0) return ahead.length > 0 && flight.aircraft.military ? 'DUE' : null;
  return there.length === 1 ? typedName(there[0], 'frequency', { now, lookups, hat: holder }) : null;
}

function nextOf(world, ship, aircraft, levels, ctx) {
  const flight = flightOfShipAircraft(world, aircraft.id), holder = flight?.facts.control.values.holder ?? null, { state } = aircraft.facts.launch;
  if (holder === null || isTanker(aircraft) || !ctx.lookups.shipsOf(holder).includes(ship) || flight.facts.dueRegard.state === 'DUE_REGARD') return null;
  const isTaken = (on, word) => { const out = dryRun(world, on, holder, [holder], word, ctx); return !out.refusal && out.changes; };
  if (state !== 'KILO') {
    const word = Object.hasOwn(levels, aircraft.id) ? null : REPORTS.find(w => isTaken(aircraft.id, w));
    return word ? { on: aircraft.id, word, isAsked: false } : null;
  }
  const asked = askedOf(world, flight);
  if (asked !== null) return { on: flight.id, word: asked, isAsked: true };
  const word = awayWord(world, ship, flight, holder, ctx);
  return word !== null && isTaken(flight.id, word) ? { on: flight.id, word, isAsked: false } : null;
}

function nextOut(world, ship, ctx) {
  const levels = popeyeLevels(world, ship);
  return Object.fromEntries(shipAircraftOf(world, ship).filter(a => a.facts.launch.values.offAt !== null && a.facts.launch.state !== 'NONE')
    .map(a => [a.id, nextOf(world, ship, a, levels, ctx)]).filter(([, next]) => next !== null));
}

module.exports = { nextOut, askedOf };
