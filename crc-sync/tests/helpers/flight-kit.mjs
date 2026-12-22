// The table helper of the fact machines' tests (STATE-MODEL-PLAN-S1 Task 1, global constraints): every transition row
// carries its citation, and every input is deep-frozen, so a transition that mutates its input fails.
//
// factTable(t, mod, rows), one row: [cite, [state, values], kind, args, want, ctx?]
//   cite   7110.65 paragraph, AIM, P/CG, 7210.3, 14 CFR, 7610.14, a ruling H<n> or `local` (DES §5.8); an empty or
//          missing cite throws before any row runs
//   want   [state, valuesSubset?]  the answer's state, and each key of valuesSubset deep-equal in its values
//          'CODE'                  a refusal with that code
//          { refusal: 'CODE', … }  a refusal whose keys include these (CHOOSE's candidates, …)
//   ctx    merged over fixtureCtx() (helpers/flight-lookups.mjs), e.g. { subjectId, world, lookups, now }
// The fact is `{ state, values, version: 0 }`. A state answer must also be a valid state of the module (its states
// and its persist.check). Every failing row is reported, with its index, kind and cite, in one assertion.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureCtx } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { isRefusal, REFUSALS } = require('../../src/flight/refusal.js');
const { checkNext } = require('../../src/flight/fact-kit.js');

/** Freeze `x` and everything reachable from it; answers `x`. */
export function deepFreeze(x) {
  if (x === null || (typeof x !== 'object' && typeof x !== 'function') || Object.isFrozen(x)) return x;
  Object.freeze(x);
  for (const k of Reflect.ownKeys(x)) deepFreeze(x[k]);
  return x;
}

const show = (x) => JSON.stringify(x);

function checkWant(mod, got, want) {
  if (typeof want === 'string') {
    if (!Object.hasOwn(REFUSALS, want)) throw new Error(`want names an unknown refusal code ${want}`);
    if (!isRefusal(got) || got.refusal !== want) throw new Error(`expected refusal ${want}, got ${show(got)}`);
    return;
  }
  if (!Array.isArray(want)) {
    if (!isRefusal(got)) throw new Error(`expected refusal ${show(want)}, got ${show(got)}`);
    for (const [k, v] of Object.entries(want)) assert.deepStrictEqual(got[k], v, `refusal key ${k}: got ${show(got)}`);
    return;
  }
  const [state, subset = {}] = want;
  if (isRefusal(got)) throw new Error(`expected ${state}, got refusal ${show(got)}`);
  const reason = checkNext(mod, got);
  if (reason) throw new Error(`answer ${show(got)} is not a valid state: ${reason}`);
  if (got.state !== state) throw new Error(`expected state ${state}, got ${got.state} ${show(got.values)}`);
  for (const [k, v] of Object.entries(subset)) assert.deepStrictEqual(got.values[k], v, `values.${k}: got ${show(got.values)}`);
}

function runRow(mod, row) {
  const [, [state, values = {}], kind, args = {}, want, rowCtx = {}] = row;
  if (!mod.states.includes(state)) throw new Error(`unknown state ${state} of ${mod.name}`);
  if (!Object.hasOwn(mod.transitions, kind)) throw new Error(`unknown kind ${kind} of ${mod.name}`);
  const fact = deepFreeze({ state, values: structuredClone(values), version: 0 });
  const ctx = deepFreeze({ ...fixtureCtx(), ...rowCtx });
  checkWant(mod, mod.transitions[kind](fact, deepFreeze(structuredClone(args)), ctx), want);
}

/**
 * Run a fact module's transition table (see the head of this file).
 * @param {import('node:test').TestContext} [t] for a diagnostic line
 * @param {object} mod a module made by defineFact
 * @param {Array} rows
 * @throws on a row without a cite (before running any), or listing every failing row
 */
export function factTable(t, mod, rows) {
  rows.forEach((row, i) => {
    if (typeof row[0] !== 'string' || !row[0].trim()) throw new Error(`${mod.name} row ${i} (${row[2]}): no cite`);
  });
  const failures = [];
  rows.forEach((row, i) => {
    try {
      runRow(mod, row);
    } catch (e) {
      failures.push(`${mod.name} row ${i} ${row[2]} (${row[0]}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  if (t && typeof t.diagnostic === 'function') t.diagnostic(`${mod.name}: ${rows.length} rows`);
}
