// The table helper of the grammar modules' tests (STATE-MODEL-PLAN-S1 Tasks 2-10, ruling R2: each grammar's test calls
// its module's `parse` directly, no router). One row: [cite, text, want, ctx?]
//   cite   as factTable's: a 7110.65 paragraph, AIM, P/CG, TBL 2-3-11/2-3-12, a ruling H<n> or `local`; empty throws
//   text   what the controller typed; it is trimmed, split on white space and upper-cased (the router's job, Task 15),
//          and its first word must match one of the module's `tokens` (else the row itself is wrong)
//   want   { kind, args }          deep-equal to the answer
//          'CODE'                  a refusal with that code
//          { refusal: 'CODE', … }  a refusal whose keys include these
//   ctx    merged over fixtureCtx({ subjectId: 'F1', hat: 'LC' }) and the table's own ctx
// Every failing row is reported, with its index, text and cite, in one assertion.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureCtx } from './flight-lookups.mjs';
import { deepFreeze } from './flight-kit.mjs';

const require = createRequire(import.meta.url);
const { isRefusal, REFUSALS } = require('../../src/flight/refusal.js');

const show = (x) => JSON.stringify(x);

/** The words the router would hand a grammar. */
export const wordsOf = (text) => text.trim().split(/\s+/).map(w => w.toUpperCase());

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
      if (!res.some(re => re.test(words[0]))) throw new Error(`first word ${words[0]} matches none of the tokens`);
      const ctx = deepFreeze({ ...fixtureCtx({ subjectId: 'F1', hat: 'LC' }), ...tableCtx, ...rowCtx });
      checkWant(mod.parse(deepFreeze(words), ctx), want);
    } catch (e) {
      failures.push(`${mod.fact} grammar row ${i} "${text}" (${cite}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  if (t && typeof t.diagnostic === 'function') t.diagnostic(`${mod.fact} grammar: ${rows.length} rows`);
}
