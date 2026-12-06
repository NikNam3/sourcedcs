'use strict';

// defineFact: the one way a fact machine is made (docs/wip/DES-STATE-MODEL.md §5.2, §5.6, §5.9; STATE-MODEL-PLAN-S1
// Task 1). A fact module is
//   { name, states, initial(args?) -> Next, transitions: { kind: (fact, args, ctx) -> Next | Refusal },
//     writers: { kind: WriterRule | WriterRule[] }, cites: { kind: string },
//     persist: { version >= 1, check(next) -> string | null, migrate?: { fromVersion: (stored) -> stored } } }
// and defineFact refuses, at load time, a kind without a writer or a cite, a writer or cite naming no kind, an unknown
// writer rule, a state or kind spelled against the convention (states UPPER_SNAKE, kinds camelCase), an initial that
// answers a state it does not have, and a persist block that cannot be read back. Every error names the fact and kind.
//
// `stored`, the argument and answer of a migrate step, is `{ state, values }`: the fact's own version counter is not
// the migration's business (record-io.js keeps it).

/** The writer rules of the shared shapes (DES §5.6, H212); a relation adds its own (`party`, relation-kit.js). */
const WRITER_BYS = Object.freeze(['controlHolder', 'movementAreaOwner', 'runwayOwner', 'clearanceIssuer', 'releaseOwner',
  'usingAgency', 'frequencyAddressee', 'role', 'anyPosition', 'world']);

const STATE_RE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const KIND_RE = /^[a-z][a-zA-Z0-9]*$/;
const DEFINED = new WeakSet();

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Check one kind's writer: a rule or a non-empty list of rules (any of), each `{ by }` with `by` in `bys`; `role`
 * names its role.
 * @param {string} where `<fact> <kind>`, for the message
 * @param {*} writer
 * @param {readonly string[]} [bys]
 * @throws naming `where` and the offending rule
 */
function checkWriter(where, writer, bys = WRITER_BYS) {
  const rules = Array.isArray(writer) ? writer : [writer];
  if (rules.length === 0 || writer === undefined) throw new Error(`${where}: no writer`);
  for (const r of rules) {
    if (!isPlain(r) || !bys.includes(r.by)) throw new Error(`${where}: unknown writer rule ${JSON.stringify(r)}`);
    if (r.by === 'role' && (typeof r.role !== 'string' || !r.role)) throw new Error(`${where}: writer rule role names no role`);
  }
}

/**
 * Why `next` is not a valid state of `mod`, or null: a known state, plain-object values, and the fact's own check.
 * @returns {string|null}
 */
function checkNext(mod, next) {
  if (!isPlain(next)) return `not a { state, values } (${JSON.stringify(next)})`;
  if (!mod.states.includes(next.state)) return `unknown state ${next.state}`;
  if (!isPlain(next.values)) return `values of ${next.state} is not an object`;
  const reason = mod.persist.check(next);
  return reason === null || reason === undefined ? null : String(reason);
}

/** Check the kinds of one table (`writers` or `cites`) against the transitions, both ways. */
function checkKindTable(name, spec, table) {
  if (!isPlain(spec[table])) throw new Error(`defineFact ${name}: ${table} is not an object`);
  for (const kind of Object.keys(spec[table])) {
    if (!Object.hasOwn(spec.transitions, kind)) throw new Error(`defineFact ${name}: ${table} names kind ${kind}, which has no transition`);
  }
}

function checkPersist(name, persist) {
  if (!isPlain(persist)) throw new Error(`defineFact ${name}: no persist block`);
  if (!Number.isInteger(persist.version) || persist.version < 1) throw new Error(`defineFact ${name}: persist.version must be an integer >= 1`);
  if (typeof persist.check !== 'function') throw new Error(`defineFact ${name}: persist.check is not a function`);
  if (persist.migrate === undefined) return;
  if (!isPlain(persist.migrate)) throw new Error(`defineFact ${name}: persist.migrate is not an object`);
  for (const [from, step] of Object.entries(persist.migrate)) {
    const v = Number(from);
    if (!Number.isInteger(v) || v < 1 || v >= persist.version) {
      throw new Error(`defineFact ${name}: persist.migrate step ${from} is not a version between 1 and ${persist.version - 1}`);
    }
    if (typeof step !== 'function') throw new Error(`defineFact ${name}: persist.migrate step ${from} is not a function`);
  }
}

/**
 * Validate and freeze a fact module.
 * @param {object} spec
 * @returns {object} the same spec, frozen (its states, transitions, writers, cites and persist too)
 * @throws on any rule above, naming the fact and the kind
 */
function defineFact(spec) {
  const name = spec && spec.name;
  if (typeof name !== 'string' || !KIND_RE.test(name)) throw new Error(`defineFact: name ${JSON.stringify(name)} is not a camelCase fact name`);
  if (!Array.isArray(spec.states) || spec.states.length === 0) throw new Error(`defineFact ${name}: no states`);
  for (const s of spec.states) if (typeof s !== 'string' || !STATE_RE.test(s)) throw new Error(`defineFact ${name}: state ${s} is not UPPER_SNAKE`);
  if (new Set(spec.states).size !== spec.states.length) throw new Error(`defineFact ${name}: a state is listed twice`);
  if (typeof spec.initial !== 'function') throw new Error(`defineFact ${name}: initial is not a function`);
  if (!isPlain(spec.transitions)) throw new Error(`defineFact ${name}: transitions is not an object`);
  checkPersist(name, spec.persist);
  checkKindTable(name, spec, 'writers');
  checkKindTable(name, spec, 'cites');
  for (const [kind, fn] of Object.entries(spec.transitions)) {
    if (!KIND_RE.test(kind)) throw new Error(`defineFact ${name}: kind ${kind} is not camelCase`);
    if (typeof fn !== 'function') throw new Error(`defineFact ${name}: kind ${kind} has no transition function`);
    if (!Object.hasOwn(spec.writers, kind)) throw new Error(`defineFact ${name}: kind ${kind} has no writer`);
    checkWriter(`defineFact ${name}: kind ${kind}`, spec.writers[kind]);
    const cite = spec.cites[kind];
    if (typeof cite !== 'string' || !cite.trim()) throw new Error(`defineFact ${name}: kind ${kind} has no cite`);
  }
  // An initial that takes no arguments is checked now; one that needs them (rules, surface, control) when called.
  if (spec.initial.length === 0) {
    const reason = checkNext(spec, spec.initial());
    if (reason) throw new Error(`defineFact ${name}: initial() answers ${reason}`);
  }
  for (const part of [spec.states, spec.transitions, spec.writers, spec.cites, spec.persist, spec.persist.migrate]) {
    if (part) Object.freeze(part);
  }
  DEFINED.add(spec);
  return Object.freeze(spec);
}

/**
 * Call a fact's initial and check its answer.
 * @returns {{ state, values }}
 * @throws naming the fact when the answer is not one of its states
 */
function initialOf(mod, args) {
  const next = mod.initial(args);
  const reason = checkNext(mod, next);
  if (reason) throw new Error(`${mod.name}: initial(${JSON.stringify(args) ?? ''}) answers ${reason}`);
  return next;
}

/**
 * A registry `name -> module` from a list of modules made by defineFact (facts/index.js: one line per module).
 * @param {string} what 'flight' or 'place', for the message
 * @param {object[]} mods
 * @returns {Readonly<Record<string, object>>}
 * @throws on a module not made by defineFact, or a name listed twice
 */
function registry(what, mods) {
  const out = {};
  for (const mod of mods) {
    if (!DEFINED.has(mod)) throw new Error(`${what} facts: ${mod && mod.name} was not made by defineFact`);
    if (Object.hasOwn(out, mod.name)) throw new Error(`${what} facts: ${mod.name} is registered twice`);
    out[mod.name] = mod;
  }
  return Object.freeze(out);
}

module.exports = { WRITER_BYS, defineFact, checkWriter, checkNext, initialOf, registry };
