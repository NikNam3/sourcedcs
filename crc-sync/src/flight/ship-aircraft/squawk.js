'use strict';

// The squawk of a jet of the air wing: one code for each side number, always the same (a ship's `deckPlan.airWing`, docs/adr/0231), so the pilot
// knows it from the briefing and nobody reads it out (CV NATOPS, prelaunch briefing: IFF mode and code are briefed). Pure.
//   freeCodeOf(world, aircraft, lookups)   that code, or null: it has none, or another live flight has it
//   codesDue(world, lookups) -> [{ aircraft, code }]   flights still on deck that have another one: a filed plan's, or one made before the side number
//                                          was known. Not once a clearance names a code, or it flies: the pilot has been told
//   giveCode(world, input, ctx)            the input `{ source: 'world', link: { subjectId, code } }`

const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { draftOf, put } = require('../engine/world.js');
const { subjectOf } = require('../engine/step.js');
const { codeHeldBy } = require('../world-reads.js');
const { allOf, isOnDeck, isUp, flightOfShipAircraft, shipAircraftOfFlight } = require('./reads.js');

const isActive = (record) => record.life.state === 'ACTIVE';

function freeCodeOf(world, aircraft, lookups) {
  const code = aircraft.side === null ? null : lookups.codeOfSide(aircraft.ship, aircraft.side), holder = code && codeHeldBy(world, code, lookups), own = flightOfShipAircraft(world, aircraft.id)?.id ?? null;
  return code && (holder === null || holder === own) ? code : null;
}

/** Whether its flight may still get another code. Of several that fly as one flight, the first one's counts. */
function isOpen(world, aircraft) {
  const flight = flightOfShipAircraft(world, aircraft.id);
  return flight !== null && isActive(flight) && !isUp(flight) && isOnDeck(world, aircraft) && flight.facts.clearance.values.code === null
    && shipAircraftOfFlight(world, flight.id)[0]?.id === aircraft.id;
}

const codesDue = (world, lookups) => allOf(world).filter(a => isActive(a) && isOpen(world, a)).flatMap((aircraft) => {
  const code = freeCodeOf(world, aircraft, lookups);
  return code && flightOfShipAircraft(world, aircraft.id).beacon !== code ? [{ aircraft, code }] : [];
});

function giveCode(world, input, { lookups }) {
  const keys = checkArgs(input.link, { required: ['subjectId', 'code'] });
  if (keys) return keys;
  if (input.source !== 'world') return refuse('BAD_ARGS', { detail: 'the code of a side number is the ship\'s file\'s' });
  const aircraft = subjectOf(world, input.link.subjectId), { code } = input.link;
  if (aircraft.refusal) return aircraft;
  if (aircraft.kind !== 'shipAircraft' || !isOpen(world, aircraft) || freeCodeOf(world, aircraft, lookups) !== code) return refuse('BAD_ARGS', { detail: `${code} is not to be given to ${aircraft.id}` });
  return { draft: put(draftOf(world), { type: 'squawk', subjectId: flightOfShipAircraft(world, aircraft.id).id }, { beacon: code }), subjectId: aircraft.id, cause: { subjectId: aircraft.id, kind: 'link' } };
}

module.exports = { freeCodeOf, codesDue, giveCode };
