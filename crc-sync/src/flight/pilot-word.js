'use strict';

// What a simulated pilot (src/traffic/) does with a transition (docs/adr/0214): one word per kind on every flight fact and
// relation, in its `pilot` table beside `writers` and `cites`. The registries stop start-up when a kind has none.
//   FLIES     the aircraft flies another way, and the pilot reads it back when a controller typed it
//   SAYS      the pilot answers, the aircraft goes on as it was
//   NOTHING   neither
//   CANNOT    no simulated pilot can do it
// An entry is a word, or `(args, { role, lookups, aircraft }) => word` where it depends: `role` is the simulated flight's in a
// relation, `aircraft` its lookups.aircraft. Only one made to land at a field (`aircraft.landsAt`, traffic/make-flight.js) takes an
// approach and a landing clearance, for that field (`forItsField`), and goes around until it is down (`whileLanding`).
// Taxi words, line up and takeoff are for one that is moved on the ground on our word (`onGround`).
// A fact may have `pilotRefusal(kind, args, flight, lookups)` beside its table: what is missing for a word it can fly.
// A recovery tanker (docs/adr/0225) is flown by a pilot of its own, who takes an altitude and flies the rest by himself: what
// another would fly he CANNOT.
// What CANNOT refuses is a controller's entry only: the world, an effect and a grant go on as for any flight. Pure.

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
 * @param {{ role?: string|null, lookups: object, aircraft?: object|null }} q
 * @returns {string} one of PILOT_WORDS
 */
function pilotWord(mod, kind, args, { role = null, lookups, aircraft = null }) {
  const entry = mod.pilot[kind];
  const word = typeof entry === 'function' ? entry(args, { role, lookups, aircraft }) : entry;
  if (!PILOT_WORDS.includes(word)) throw new Error(`${mod.name ?? mod.kind} ${kind}: ${word} is no pilot word`);
  return word;
}

/** `word` for an aircraft on its way to land at a field, else CANNOT. */
const whileLanding = (word) => (_args, { aircraft }) => (aircraft?.landsAt ? word : 'CANNOT');
/** The same, and only at that field: `isFlown(args)` says of what is asked there whether a simulated pilot can do it. */
const forItsField = (word, isFlown = () => true) => (args, q) => (
  isFlown(args) && q.lookups.fieldOf(args.runwayEnd) === q.aircraft?.landsAt ? whileLanding(word)(args, q) : 'CANNOT');

/** `word` for one that is moved on the ground on our word (`aircraft.taxisAt`, ground/; docs/adr/0221), at that field, else CANNOT. */
const onGround = (word) => (args, { lookups, aircraft }) => {
  const field = args.field ?? (args.runwayEnd ? lookups.fieldOf(args.runwayEnd) : null) ?? aircraft?.taxisAt;
  return aircraft?.taxisAt && field === aircraft.taxisAt ? word : 'CANNOT';
};

/** Whether a simulated aircraft flies it. False before it has one: a strip is written before its aircraft is there. */
const isSimulated = (flightId, lookups) => lookups.aircraft(flightId)?.simulated === true;

const TANKER_FLIES = Object.freeze({ vertical: Object.freeze(['maintain', 'block']) });

const unable = (flight) => refuse('PILOT_UNABLE', { detail: flight.callsign });

/**
 * A controller's entry on a flight's fact; `isTanker`: it is a recovery tanker.
 * @returns {object|null} PILOT_UNABLE or what the fact says is missing, null when nothing is in the way
 */
function factRefusal(mod, kind, args, flight, { lookups, isTanker = false }) {
  if (flight.kind !== 'flight') return null;
  if (!isTanker && !isSimulated(flight.id, lookups)) return null;
  const word = pilotWord(mod, kind, args, { lookups, aircraft: lookups.aircraft(flight.id) });
  if (word === 'CANNOT' || (isTanker && word === 'FLIES' && !TANKER_FLIES[mod.name]?.includes(kind))) return unable(flight);
  return mod.pilotRefusal?.(kind, args, flight, lookups) ?? null;
}

/** The same for a relation: every flight in it is asked, whoever's strip it was typed on. */
function relationRefusal(mod, kind, args, parties, world, lookups) {
  const cannot = parties.find(p => p.flightId !== undefined && isSimulated(p.flightId, lookups)
    && pilotWord(mod, kind, args, { role: p.role, lookups }) === 'CANNOT');
  return cannot ? unable(world.flights[cannot.flightId]) : null;
}

module.exports = { PILOT_WORDS, checkPilotTable, pilotWord, whileLanding, forItsField, onGround, factRefusal, relationRefusal };
