'use strict';

// What a scenario step expects, matched against the world (STATE-MODEL-PLAN-S1 Task 16; H211). Each key of `expect`:
//   <flightId>.<fact>        the fact's state; its values for the subset
//   <flightId>.separation    computeSeparation's regime; the answer { regime, responsible, outside } for the subset
//   <flightId>.life          life.state; the life object for the subset
//   <flightId>.request       the newest request on the flight (opening order, R4), whatever its state; the request
//                            for the subset (`to`, `from`, `fact`, `transition`, …). No request: state null.
//   <flightId>.request.<x>   the same among the requests on fact <x> (or relation kind <x>)
// A value is a state, or [state, subset]. A subset matches when every key it names matches: objects recursively (keys
// it leaves out are not checked), arrays element by element and of the same length, anything else strictly (null is a
// value). A step's `refuse` is a refusal code, or [code, subset of the refusal].
// Every mismatch is one line naming the key, what was expected and what is there.

const { computeSeparation } = require('../facts/separation.js');
const { compareIds } = require('../requests.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const show = (x) => JSON.stringify(x);

/** The first place `actual` does not match `expected` (see the head of this file), as `path: …`, or null. */
function subsetMismatch(actual, expected, path) {
  if (isPlain(expected)) {
    if (!isPlain(actual)) return `${path}: expected an object, got ${show(actual)}`;
    for (const [k, v] of Object.entries(expected)) {
      if (!Object.hasOwn(actual, k)) return `${path}.${k}: missing (expected ${show(v)})`;
      const m = subsetMismatch(actual[k], v, `${path}.${k}`);
      if (m) return m;
    }
    return null;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return `${path}: expected ${show(expected)}, got ${show(actual)}`;
    for (let i = 0; i < expected.length; i++) {
      const m = subsetMismatch(actual[i], expected[i], `${path}[${i}]`);
      if (m) return m;
    }
    return null;
  }
  return Object.is(actual, expected) ? null : `${path}: expected ${show(expected)}, got ${show(actual)}`;
}

/** The newest request on `flightId` (on fact or relation kind `on` when given), or null. */
function newestRequest(world, flightId, on) {
  const mine = Object.values(world.requests)
    .filter(r => r.subjectId === flightId && (on === undefined || r.fact === on || (r.relation && r.relation.kind === on)))
    .sort((a, b) => compareIds(a.id, b.id));
  return mine.length ? mine[mine.length - 1] : null;
}

/** `{ state, whole }` for one expect key, or `{ error }`. */
function observed(world, key, lookups) {
  const dot = key.indexOf('.');
  const [id, what] = dot < 0 ? [key, ''] : [key.slice(0, dot), key.slice(dot + 1)];
  const flight = Object.hasOwn(world.flights, id) ? world.flights[id] : null;
  if (!flight) return { error: `${key}: no flight ${id}` };
  if (what === 'separation') {
    const sep = computeSeparation(flight, world, lookups);
    return { state: sep.regime, whole: sep };
  }
  if (what === 'life') return { state: flight.life.state, whole: flight.life };
  if (what === 'request' || what.startsWith('request.')) {
    const req = newestRequest(world, id, what === 'request' ? undefined : what.slice('request.'.length));
    return { state: req ? req.state : null, whole: req };
  }
  if (!Object.hasOwn(flight.facts, what)) return { error: `${key}: no fact ${what}` };
  return { state: flight.facts[what].state, whole: flight.facts[what].values };
}

/** [state, subset] from an expected value. */
function partsOf(key, value) {
  if (typeof value === 'string' || value === null) return [value, undefined];
  if (Array.isArray(value) && value.length === 2 && (typeof value[0] === 'string' || value[0] === null) && isPlain(value[1])) return value;
  throw new Error(`scenario: expect ${key}: a state or [state, subset]`);
}

/**
 * @param {object} world
 * @param {Record<string, string|[string, object]>|undefined} expect
 * @param {object} lookups the scenario's lookups (separation reads roleOf)
 * @returns {string[]} the mismatches
 */
function matchExpect(world, expect, lookups) {
  if (expect === undefined) return [];
  if (!isPlain(expect)) throw new Error('scenario: expect is an object');
  const out = [];
  for (const [key, value] of Object.entries(expect)) {
    const [state, subset] = partsOf(key, value);
    const got = observed(world, key, lookups);
    if (got.error) {
      out.push(got.error);
      continue;
    }
    if (got.state !== state) {
      out.push(`${key}: expected ${state}, got ${got.state} ${show(got.whole)}`);
      continue;
    }
    const m = subset === undefined ? null : subsetMismatch(got.whole, subset, key);
    if (m) out.push(m);
  }
  return out;
}

/**
 * @param {object|null} refusal what the step was answered (null: applied)
 * @param {string|[string, object]|undefined} expected the step's `refuse`
 * @returns {string[]} the mismatches
 */
function matchRefusal(refusal, expected) {
  if (expected === undefined) return refusal ? [`refused ${refusal.refusal}${refusal.detail ? ` (${refusal.detail})` : ''} ${show(refusal)}`] : [];
  const [code, subset] = partsOf('refuse', expected);
  if (!refusal) return [`expected refusal ${code}, but it applied`];
  if (refusal.refusal !== code) return [`expected refusal ${code}, got ${refusal.refusal} ${show(refusal)}`];
  const m = subset === undefined ? null : subsetMismatch(refusal, subset, 'refuse');
  return m ? [m] : [];
}

module.exports = { matchExpect, matchRefusal, subsetMismatch };
