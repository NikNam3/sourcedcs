// The table helper of the grammar modules' tests (STATE-MODEL-PLAN-S1 Tasks 2-10, ruling R2: each grammar's test calls
// its module's `parse` directly, no router). One row: [cite, text, want, ctx?]
//   cite   as factTable's: a 7110.65 paragraph, AIM, P/CG, TBL 2-3-11/2-3-12, a ruling H<n> or `local`; empty throws
//   text   what the controller typed; it is trimmed, split on white space and upper-cased, `X` and its word one head (the router's job),
//          and its first word must match exactly one of the module's `tokens` (else the row itself is wrong: the
//          router hands a module only words one of its tokens claims, and two claiming tokens hide a collision)
//   want   { kind, args }          deep-equal to the answer
//          'CODE'                  a refusal with that code
//          { refusal: 'CODE', … }  a refusal whose keys include these
//   ctx    merged over fixtureCtx({ subjectId: 'F1', hat: 'LC' }) and the table's own ctx
// Every failing row is reported, with its index, text and cite, in one assertion.
// withFlight(facts, id = 'F1') builds a world holding one subject flight, for parses and transitions that read the
// flight's other facts: `{ subjectId: id, world }`, to spread into a row's ctx.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureCtx } from './flight-lookups.mjs';
import { deepFreeze } from './flight-kit.mjs';

const require = createRequire(import.meta.url);
const { isRefusal, REFUSALS } = require('../../src/flight/refusal.js');
const { headed } = require('../../src/flight/grammar/words.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');

const show = (x) => JSON.stringify(x);

/** The words the router would hand a grammar. */
export const wordsOf = (text) => headed(text.trim().split(/\s+/).map(w => w.toUpperCase()));

function checkWant(got, want) {
  if (typeof want === 'string') {
    if (!Object.hasOwn(REFUSALS, want)) throw new Error(`want names an unknown refusal code ${want}`);
    if (!isRefusal(got) || got.refusal !== want) throw new Error(`expected refusal ${want}, got ${show(got)}`);
    return;
  }
  if (Object.hasOwn(want, 'refusal')) {
    if (!isRefusal(got)) throw new Error(`expected refusal ${show(want)}, got ${show(got)}`);
    for (const [k, v] of Object.entries(want)) assert.deepStrictEqual(got[k], v, `refusal key ${k}: got ${show(got)}`);
    return;
  }
  if (isRefusal(got)) throw new Error(`expected ${show(want)}, got refusal ${show(got)}`);
  assert.deepStrictEqual(got, want);
}

/**
 * Run a grammar module's table (see the head of this file).
 * @param {import('node:test').TestContext} [t]
 * @param {{ fact: string, tokens: string[], parse: Function }} mod
 * @param {Array} rows
 * @param {object} [tableCtx] merged into every row's ctx
 */
export function grammarTable(t, mod, rows, tableCtx = {}) {
  rows.forEach((row, i) => {
    if (typeof row[0] !== 'string' || !row[0].trim()) throw new Error(`${mod.fact} grammar row ${i} (${row[1]}): no cite`);
  });
  const res = mod.tokens.map(s => new RegExp(s));
  const failures = [];
  rows.forEach(([cite, text, want, rowCtx = {}], i) => {
    try {
      const words = wordsOf(text);
      const claims = res.filter(re => re.test(words[0])).length;
      if (claims !== 1) throw new Error(`first word ${words[0]} matches ${claims} of the tokens, not exactly one`);
      const ctx = deepFreeze({ ...fixtureCtx({ subjectId: 'F1', hat: 'LC' }), ...tableCtx, ...rowCtx });
      checkWant(mod.parse(deepFreeze(words), ctx), want);
    } catch (e) {
      failures.push(`${mod.fact} grammar row ${i} "${text}" (${cite}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  if (t && typeof t.diagnostic === 'function') t.diagnostic(`${mod.fact} grammar: ${rows.length} rows`);
}

/**
 * A world with one flight `id` whose facts are `facts` ({ name: { state, values } }, version 0 each), and the ctx
 * members that name it.
 * @returns {{ subjectId: string, world: object }}
 */
export function withFlight(facts, id = 'F1') {
  const world = emptyWorld();
  world.flights[id] = {
    kind: 'flight', id, callsign: 'TEST11', facts: Object.fromEntries(Object.entries(facts)
      .map(([name, f]) => [name, { state: f.state, values: f.values ?? {}, version: 0 }])),
  };
  return { subjectId: id, world };
}
