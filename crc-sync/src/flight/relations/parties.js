'use strict';

// Shared pieces of the relation modules (STATE-MODEL-PLAN-S1 Task 10): party builders, the check of the other flights
// a relation names, and the strict-args/one-way-step helpers. Not a relation itself, so relations/index.js does not
// list it.

const { refuse } = require('../refusal.js');
const { checkArgs } = require('../fact-kit.js');

const flight = (role, flightId, order) => (order === undefined ? { role, flightId } : { role, flightId, order });
const position = (role, positionId) => ({ role, positionId });
const airspace = (role, airspaceId) => ({ role, airspaceId });

/** The party with `role`, or undefined. */
const partyWith = (relation, role) => relation.parties.find(p => p.role === role);

/**
 * Check the other flights a relation names: a non-empty list of distinct ids, none the strip's own flight, each an
 * ACTIVE flight of the world.
 * @returns {null | Refusal} BAD_ARGS, UNKNOWN_SUBJECT or SUBJECT_ENDED
 */
function otherFlights(ids, ctx) {
  if (!Array.isArray(ids) || ids.length === 0) return refuse('BAD_ARGS', { detail: 'names no other flight' });
  if (new Set(ids).size !== ids.length) return refuse('BAD_ARGS', { detail: 'a flight is named twice' });
  for (const id of ids) {
    if (id === ctx.subjectId) return refuse('BAD_ARGS', { detail: 'the flight itself is not the other party' });
    const fl = typeof id === 'string' ? ctx.world.flights[id] : undefined;
    if (!fl) return refuse('UNKNOWN_SUBJECT', { detail: String(id) });
    if (fl.life.state !== 'ACTIVE') return refuse('SUBJECT_ENDED', { detail: id });
  }
  return null;
}

/**
 * A step that takes no args and goes from one of `from` to `to`, keeping values (an argument-free kind into the state
 * it is in is BAD_TRANSITION, questions.md Q4 a).
 */
function plainStep(kind, from, to) {
  return (relation, args) => {
    const bad = checkArgs(args, {});
    if (bad) return bad;
    if (!from.includes(relation.state)) return refuse('BAD_TRANSITION', { detail: `${kind} from ${relation.state}` });
    return { state: to, values: relation.values };
  };
}

module.exports = { flight, position, airspace, partyWith, otherFlights, plainStep };
