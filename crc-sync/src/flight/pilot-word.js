'use strict';

// What a simulated pilot (src/traffic/) does with a transition (docs/adr/0214): one word per kind on every flight fact and
// relation, in its `pilot` table beside `writers` and `cites`. The registries stop start-up when a kind has none.
//   FLIES     the aircraft flies another way, and the pilot reads it back when a controller typed it
//   SAYS      the pilot answers, the aircraft goes on as it was
//   NOTHING   neither
//   CANNOT    no simulated pilot can do it
// An entry is a word, or `(args, { role, lookups }) => word` where it depends: `role` is the simulated flight's in a relation.
// A recovery tanker (docs/adr/0225) is flown by a pilot of its own, who takes an altitude and flies the rest by himself: what another would fly
// he CANNOT. What CANNOT refuses is a controller's entry only: the world, an effect and a grant go on as for any flight. Pure.

const { refuse } = require('./refusal.js');

const PILOT_WORDS = Object.freeze(['FLIES', 'SAYS', 'NOTHING', 'CANNOT']);

/** @throws naming `where` and the kind: one without an entry, one it does not have, an entry that is no word */
function checkPilotTable(where, pilot, kinds) {
  if (pilot === null || typeof pilot !== 'object') throw new Error(`${where}: no pilot table`);
  for (const kind of Object.keys(pilot)) if (!kinds.includes(kind)) throw new Error(`${where}: pilot names kind ${kind}, which it does not have`);
  for (const kind of kinds) {
    if (!Object.hasOwn(pilot, kind)) throw new Error(`${where}: kind ${kind} has no pilot word`);
    const entry = pilot[kind];
    if (typeof entry !== 'function' && !PILOT_WORDS.includes(entry)) throw new Error(`${where}: kind ${kind}: ${entry} is no pilot word`);
  }
}

/**
 * @param {object} mod a flight fact or relation module
 * @param {{ role?: string|null, lookups: object }} q
 * @returns {string} one of PILOT_WORDS
 */
function pilotWord(mod, kind, args, { role = null, lookups }) {
  const entry = mod.pilot[kind];
  const word = typeof entry === 'function' ? entry(args, { role, lookups }) : entry;
  if (!PILOT_WORDS.includes(word)) throw new Error(`${mod.name ?? mod.kind} ${kind}: ${word} is no pilot word`);
  return word;
}

/** Whether a simulated aircraft flies it. False before it has one: a strip is written before its aircraft is there. */
const isSimulated = (flightId, lookups) => lookups.aircraft(flightId)?.simulated === true;

const TANKER_FLIES = Object.freeze({ vertical: Object.freeze(['maintain', 'block']) });

const unable = (flight) => refuse('PILOT_UNABLE', { detail: flight.callsign });

/** A controller's entry on a flight's fact; `isTanker`: it is a recovery tanker. @returns {object|null} PILOT_UNABLE, null when nothing is in the way */
function factRefusal(mod, kind, args, flight, { lookups, isTanker = false }) {
  if (flight.kind !== 'flight') return null;
  if (!isTanker && !isSimulated(flight.id, lookups)) return null;
  const word = pilotWord(mod, kind, args, { lookups });
  return word === 'CANNOT' || (isTanker && word === 'FLIES' && !TANKER_FLIES[mod.name]?.includes(kind)) ? unable(flight) : null;
}

/** The same for a relation: every flight in it is asked, whoever's strip it was typed on. */
function relationRefusal(mod, kind, args, parties, world, lookups) {
  const cannot = parties.find(p => p.flightId !== undefined && isSimulated(p.flightId, lookups)
    && pilotWord(mod, kind, args, { role: p.role, lookups }) === 'CANNOT');
  return cannot ? unable(world.flights[cannot.flightId]) : null;
}

module.exports = { PILOT_WORDS, checkPilotTable, pilotWord, factRefusal, relationRefusal };
