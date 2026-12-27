'use strict';

// A parsed entry (grammar/index.js parseEntry) as the engine's input (docs/wip/DES-STATE-MODEL.md §5.1, §5.7): shared by
// the wire's entry handler and the suggestions' dry run, so both mean the same thing.
//   routedTo(parsed, world)               what the entry writes: its fact, its relation kind, or for an answer word the
//                                         request's
//                                         request's; for a word that changes the record itself (grammar/ship-aircraft.js) `link`, `callsign` or `life`
//   baseOf(parsed, world, subjectId)      the version the entry is based on now, undefined when it is based on nothing
//                                         (an answer word, a word that creates a relation)
//   inputOf(parsed, { hat, sessionHats, subjectId }, basedOnVersion)   the Input, source `controller`

const { recordOf } = require('./engine/world.js');

const own = (table, id) => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null);

/** The entry writes a fact or a relation that exists: a version it must be based on. */
const isBased = (parsed) => parsed.answer === undefined
  && (parsed.fact !== undefined || (parsed.relationId !== undefined && parsed.relationId !== null));

/** @returns {string|null} see the head of this file */
function routedTo(parsed, world) {
  if (parsed.fact !== undefined) return parsed.fact;
  if (parsed.relation !== undefined) return parsed.relation;
  if (parsed.link !== undefined) return 'link';
  if (parsed.rename !== undefined) return 'callsign';
  if (parsed.end !== undefined) return 'life';
  const req = own(world.requests, parsed.requestId);
  return req ? (req.fact ?? req.relation.kind) : null;
}

/** @returns {number|undefined} see the head of this file */
function baseOf(parsed, world, subjectId) {
  if (!isBased(parsed)) return undefined;
  if (parsed.fact === undefined) return own(world.relations, parsed.relationId)?.version;
  return recordOf(world, subjectId)?.facts[parsed.fact]?.version;
}

/** @returns {object} the engine Input (see the head of this file) */
function inputOf(parsed, { hat, sessionHats, subjectId }, basedOnVersion) {
  const base = { source: 'controller', hat, sessionHats };
  if (parsed.answer !== undefined) return { ...base, answer: parsed.answer, requestId: parsed.requestId, args: {} };
  const itself = ['link', 'end', 'rename'].find(k => parsed[k] !== undefined);
  if (itself) return { ...base, [itself]: { subjectId, ...parsed[itself] } };
  const input = { ...base, subjectId, ...parsed };
  return isBased(parsed) ? { ...input, basedOnVersion } : input;
}

module.exports = { isBased, routedTo, baseOf, inputOf };
