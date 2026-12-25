'use strict';

// defineRelation: the one way a relation machine is made (docs/wip/DES-STATE-MODEL.md §5.5, §5.6; STATE-MODEL-PLAN-S1
// Task 10; questions.md Q23). It mirrors defineFact (fact-kit.js). A relation module is
//   { kind, states, creates, initial(args, ctx) -> { state, values, parties } | Refusal,
//     transitions: { kind: (relation, args, ctx) -> { state, values, parties? } | Refusal },
//     writers: { kind: WriterRule | WriterRule[] }, cites: { kind: string },
//     persist: { version >= 1, check({ state, values, parties }) -> string | null },
//     requestFor?(relation, ctx) -> null | { to, transition: { kind, args } },
//     onFlightEnded?(relation, flightId) -> null | { kind, args } }
// `creates` names the kind that makes the relation (point-out `propose`, MARSA `record`, …; an input with no
// relationId); `initial` is that kind's transition, and it names the parties. writers and cites cover `creates` and
// every transition, both ways. A relation's writer rules are a fact's plus `party` (any Position party is the hat, or
// the hat holds control of a flight party; ruling R5) and `areaAgency` (whose airspace it is); `controlHolder` means the control holder of the first flight
// party, so every module lists the strip's flight first. For a creating kind the rules are evaluated over the parties
// `initial` answers. `requestFor` says whom a fresh relation asks (point-out PROPOSED): the
// engine (Task 14) opens that request with `relation: { kind, id }`; null opens none. `onFlightEnded` says how the
// relation ends when the record of one of its flight parties ends (STATE-MODEL-PLAN-S2 Task 2, questions.md Q10): the
// step engine/end.js derives in the same item, or null when it has ended already. engine/end.js requires it of every
// registered module.
//
//   Relation = { id, kind, state, parties: [{ role, flightId | positionId | airspaceId, order? }], values, version }
// A pair is a list of two (H212); a formation, a tanker with several receivers and a package have the same shape.
// One relation of a kind per party set while it is in force: createRelation refuses a second BAD_ARGS "<kind> with
// <callsign> already in force" (`local`, supervisor ruling on fix lane B), so an end word's CHOOSE is always answered by
// typing a callsign (R1 M2).

const { WRITER_BYS, checkWriter } = require('./fact-kit.js');
const { checkPilotTable } = require('./pilot-word.js');
const { refuse, isRefusal } = require('./refusal.js');

const RELATION_WRITER_BYS = Object.freeze([...WRITER_BYS, 'party', 'areaAgency']);
const PARTY_IDS = Object.freeze(['flightId', 'positionId', 'airspaceId']);
const STATE_RE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const KIND_RE = /^[a-z][a-zA-Z0-9]*$/;
const DEFINED = new WeakSet();

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x.length > 0;

/** Why `parties` is not a party list, or null. */
function partiesProblem(parties) {
  if (!Array.isArray(parties) || parties.length === 0) return 'parties must be a non-empty list';
  for (const [i, p] of parties.entries()) {
    if (!isPlain(p)) return `party ${i} is not an object`;
    for (const k of Object.keys(p)) if (k !== 'role' && k !== 'order' && !PARTY_IDS.includes(k)) return `party ${i}: unknown key ${k}`;
    if (!isText(p.role)) return `party ${i}: role must be a non-empty string`;
    const ids = PARTY_IDS.filter(k => p[k] !== undefined);
    if (ids.length !== 1 || !isText(p[ids[0]])) return `party ${i}: names exactly one of ${PARTY_IDS.join(', ')}`;
    if (p.order !== undefined && (!Number.isInteger(p.order) || p.order < 1)) return `party ${i}: order must be an integer >= 1`;
  }
  return null;
}

/** Why `next` is not a valid answer of `mod`, or null. */
function nextProblem(mod, next) {
  if (!isPlain(next)) return `not a { state, values } (${JSON.stringify(next)})`;
  if (!mod.states.includes(next.state)) return `unknown state ${next.state}`;
  if (!isPlain(next.values)) return `values of ${next.state} is not an object`;
  const p = partiesProblem(next.parties);
  if (p) return p;
  const reason = mod.persist.check(next);
  return reason === null || reason === undefined ? null : String(reason);
}

function checkTables(kind, spec, kinds) {
  for (const table of ['writers', 'cites']) {
    if (!isPlain(spec[table])) throw new Error(`defineRelation ${kind}: ${table} is not an object`);
    for (const k of Object.keys(spec[table])) if (!kinds.includes(k)) throw new Error(`defineRelation ${kind}: ${table} names kind ${k}, which it does not have`);
  }
  for (const k of kinds) {
    if (!KIND_RE.test(k)) throw new Error(`defineRelation ${kind}: kind ${k} is not camelCase`);
    if (!Object.hasOwn(spec.writers, k)) throw new Error(`defineRelation ${kind}: kind ${k} has no writer`);
    checkWriter(`defineRelation ${kind}: kind ${k}`, spec.writers[k], RELATION_WRITER_BYS);
    const cite = spec.cites[k];
    if (typeof cite !== 'string' || !cite.trim()) throw new Error(`defineRelation ${kind}: kind ${k} has no cite`);
  }
}

/**
 * Validate and freeze a relation module.
 * @returns {object} the same spec, frozen
 * @throws on any rule at the head of this file, naming the relation and the kind
 */
function defineRelation(spec) {
  const kind = spec && spec.kind;
  if (typeof kind !== 'string' || !KIND_RE.test(kind)) throw new Error(`defineRelation: kind ${JSON.stringify(kind)} is not camelCase`);
  if (!Array.isArray(spec.states) || spec.states.length === 0) throw new Error(`defineRelation ${kind}: no states`);
  for (const s of spec.states) if (typeof s !== 'string' || !STATE_RE.test(s)) throw new Error(`defineRelation ${kind}: state ${s} is not UPPER_SNAKE`);
  if (new Set(spec.states).size !== spec.states.length) throw new Error(`defineRelation ${kind}: a state is listed twice`);
  if (typeof spec.initial !== 'function') throw new Error(`defineRelation ${kind}: initial is not a function`);
  if (!isPlain(spec.transitions)) throw new Error(`defineRelation ${kind}: transitions is not an object`);
  for (const [k, fn] of Object.entries(spec.transitions)) {
    if (typeof fn !== 'function') throw new Error(`defineRelation ${kind}: kind ${k} has no transition function`);
  }
  if (!isText(spec.creates) || Object.hasOwn(spec.transitions, spec.creates)) {
    throw new Error(`defineRelation ${kind}: creates must name the creating kind, which is not also a transition`);
  }
  const kinds = [spec.creates, ...Object.keys(spec.transitions)];
  checkTables(kind, spec, kinds);
  if (spec.pilot !== undefined) checkPilotTable(`defineRelation ${kind}`, spec.pilot, kinds);
  const persist = spec.persist;
  if (!isPlain(persist) || !Number.isInteger(persist.version) || persist.version < 1 || typeof persist.check !== 'function') {
    throw new Error(`defineRelation ${kind}: persist must be { version >= 1, check }`);
  }
  if (spec.requestFor !== undefined && typeof spec.requestFor !== 'function') throw new Error(`defineRelation ${kind}: requestFor is not a function`);
  if (spec.onFlightEnded !== undefined && typeof spec.onFlightEnded !== 'function') {
    throw new Error(`defineRelation ${kind}: onFlightEnded is not a function`);
  }
  for (const part of [spec.states, spec.transitions, spec.writers, spec.cites, persist, spec.pilot]) if (part) Object.freeze(part);
  DEFINED.add(spec);
  return Object.freeze(spec);
}

/**
 * A relation record, version 0. Bad arguments are programming errors and throw.
 * @param {{ id, kind, state, parties, values? }} spec
 */
function newRelation({ id, kind, state, parties, values = {} }) {
  if (!isText(id)) throw new Error('newRelation: id must be a non-empty string');
  if (!isText(kind)) throw new Error(`newRelation ${id}: kind must be a non-empty string`);
  if (!isText(state)) throw new Error(`newRelation ${id}: state must be a non-empty string`);
  const p = partiesProblem(parties);
  if (p) throw new Error(`newRelation ${id}: ${p}`);
  if (!isPlain(values)) throw new Error(`newRelation ${id}: values is not an object`);
  return { id, kind, state, parties: parties.map(x => ({ ...x })), values, version: 0 };
}

/**
 * The party set a relation is one of a kind for (`local`, supervisor ruling on fix lane B; R1 M2): its flights and
 * airspaces, whatever their roles (a pair seen from either strip is one pair; MARSA's order is not a second MARSA); a
 * relation with fewer than two of those (a point-out: one flight and its Positions) adds its Positions with their roles.
 */
function partyKey(parties) {
  const subjects = parties.filter(p => p.positionId === undefined).map(p => p.flightId ?? p.airspaceId);
  const positions = subjects.length < 2 ? parties.filter(p => p.positionId !== undefined).map(p => `${p.role}:${p.positionId}`) : [];
  return [...subjects, ...positions].sort().join(' ');
}

/** A relation still in force: its module still has an end step for it (as engine/end.js and visibility.js read it). */
const inForce = (mod, relation) => typeof mod.onFlightEnded === 'function'
  && relation.parties.some(p => p.flightId !== undefined && mod.onFlightEnded(relation, p.flightId) !== null);

/**
 * BAD_ARGS when a relation of `mod`'s kind over the same party set is already in force (see partyKey), naming the other
 * flights' callsigns (else the airspaces, else the Positions), so one callsign always answers a CHOOSE of the end words.
 */
function duplicateProblem(mod, parties, ctx) {
  const relations = ctx && ctx.world && isPlain(ctx.world.relations) ? Object.values(ctx.world.relations) : [];
  const key = partyKey(parties);
  if (!relations.some(r => r.kind === mod.kind && partyKey(r.parties) === key && inForce(mod, r))) return null;
  const flights = ctx.world.flights ?? {};
  const others = parties.filter(p => p.flightId !== undefined && p.flightId !== ctx.subjectId)
    .map(p => flights[p.flightId]?.callsign ?? p.flightId);
  const airspaces = parties.filter(p => p.airspaceId !== undefined).map(p => p.airspaceId);
  const name = [others, airspaces, parties.map(p => p.positionId).filter(isText)].find(l => l.length > 0).join(' ');
  return refuse('BAD_ARGS', { detail: `${mod.kind} with ${name} already in force` });
}

/**
 * Make a relation with its creating kind.
 * @returns {object} Relation (version 0) | Refusal (UNKNOWN_KIND when `kind` is not the module's `creates`; BAD_ARGS
 *   when one of its kind over the same parties is already in force, duplicateProblem)
 * @throws when `initial` answers something that is not a valid relation (a programming error)
 */
function createRelation(mod, id, kind, args, ctx) {
  if (kind !== mod.creates) return refuse('UNKNOWN_KIND', { detail: `${mod.kind} is made by ${mod.creates}, not ${kind}` });
  const next = mod.initial(args, ctx);
  if (isRefusal(next)) return next;
  const problem = nextProblem(mod, next);
  if (problem) throw new Error(`${mod.kind} ${kind}: ${problem}`);
  const duplicate = duplicateProblem(mod, next.parties, ctx);
  if (duplicate) return duplicate;
  return newRelation({ id, kind: mod.kind, state: next.state, parties: next.parties, values: next.values });
}

/**
 * One step of an existing relation: the new relation, version + 1, its parties kept unless the step names them.
 * @returns {object} Relation | Refusal (UNKNOWN_KIND for a kind it has no transition for, the creating one included)
 * @throws when the transition answers something that is not a valid relation (a programming error)
 */
function stepRelation(mod, relation, kind, args, ctx) {
  if (!Object.hasOwn(mod.transitions, kind)) return refuse('UNKNOWN_KIND', { detail: `${mod.kind} has no step ${kind}` });
  const out = mod.transitions[kind](relation, args, ctx);
  if (isRefusal(out)) return out;
  const next = { state: out && out.state, values: out && out.values, parties: (out && out.parties) ?? relation.parties };
  const problem = nextProblem(mod, next);
  if (problem) throw new Error(`${mod.kind} ${kind}: ${problem}`);
  return { ...relation, state: next.state, values: next.values, parties: next.parties, version: relation.version + 1 };
}

/**
 * The registry `kind -> module` (relations/index.js: one line per module).
 * @throws on a module not made by defineRelation, a kind listed twice, or one without its pilot words (pilot-word.js)
 */
function relationRegistry(mods) {
  const out = {};
  for (const mod of mods) {
    if (!DEFINED.has(mod)) throw new Error(`relations: ${mod && mod.kind} was not made by defineRelation`);
    if (Object.hasOwn(out, mod.kind)) throw new Error(`relations: ${mod.kind} is registered twice`);
    if (mod.pilot === undefined) throw new Error(`relations: ${mod.kind} has no pilot table`);
    out[mod.kind] = mod;
  }
  return Object.freeze(out);
}

module.exports = { RELATION_WRITER_BYS, PARTY_IDS, defineRelation, newRelation, createRelation, stepRelation,
  relationRegistry, partiesProblem };
