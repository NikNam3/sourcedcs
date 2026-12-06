'use strict';

// The pieces every effect row is made of (docs/wip/DES-STATE-MODEL.md §5.3; STATE-MODEL-PLAN-S1 Task 13). A row is
// `{ id, cite, derive(change, world, ctx) -> Derived[] }`; `world` is the world AFTER the change, so a row reads the
// facts as they now stand. Reads answer null for anything the world does not hold: an effect never guesses.

const { compareIds } = require('../requests.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** @returns {object|null} the flight `id` of the world, or null (a place, or nothing) */
function flightOf(world, id) {
  return typeof id === 'string' && Object.hasOwn(world.flights, id) ? world.flights[id] : null;
}

/** @returns {{ state, values, version }|null} the fact `name` of flight `id`, or null */
function factOf(world, id, name) {
  const fl = flightOf(world, id);
  return fl && fl.facts && Object.hasOwn(fl.facts, name) ? fl.facts[name] : null;
}

/** @returns {string|null} the state of the fact `name` of flight `id`, or null */
const stateOf = (world, id, name) => factOf(world, id, name)?.state ?? null;

/** The change is a fact change of `fact`, one of `kinds` (any kind when not given). */
const factChange = (c, fact, kinds) => c.fact === fact && (!kinds || kinds.includes(c.kind));
/** The change is a relation change of `relation`, one of `kinds` (any kind when not given). */
const relationChange = (c, relation, kinds) => c.relation === relation && (!kinds || kinds.includes(c.kind));
/** The change was typed by a controller; `hat` the Position, or null. */
const controllerHat = (c) => (c.input && c.input.source === 'controller' && typeof c.input.hat === 'string' ? c.input.hat : null);

/** A derived fact input (source 'effect': no authority, no version check, Task 14). */
const input = (subjectId, fact, kind, args = {}) => ({ input: { source: 'effect', subjectId, fact, kind, args } });
/** A derived relation input on an existing relation; `subjectId` its strip's flight. */
const relationInput = (subjectId, relation, relationId, kind, args) => ({ input: { source: 'effect', subjectId, relation,
  relationId, kind, args } });

/** The first party with `role`, or undefined. */
const partyWith = (relation, role) => relation.parties.find(p => p.role === role);
/** The relation's first flight party's id (the strip's flight, relation-kit.js), or null. */
const firstFlight = (relation) => relation.parties.find(p => p.flightId !== undefined)?.flightId ?? null;

/** The world's relations of `kind` in one of `states`, matching `pick`, in id order (R4). */
function relationsWhere(world, kind, states, pick) {
  return Object.values(world.relations)
    .filter(r => r.kind === kind && states.includes(r.state) && pick(r))
    .sort((a, b) => compareIds(a.id, b.id));
}

/**
 * One row of the table.
 * @param {string} id the row's number (Q28: a derived input that still refuses names it)
 * @param {string} cite its FAA paragraph, ruling or `local`
 * @param {(change, world, ctx) => object[]} derive
 */
function row(id, cite, derive) {
  if (typeof id !== 'string' || !id || typeof cite !== 'string' || !cite.trim() || typeof derive !== 'function') {
    throw new Error(`effect row ${id}: needs an id, a cite and a derive`);
  }
  return Object.freeze({ id, cite, derive });
}

module.exports = { isPlain, flightOf, factOf, stateOf, factChange, relationChange, controllerHat, input, relationInput,
  partyWith, firstFlight, relationsWhere, row };
