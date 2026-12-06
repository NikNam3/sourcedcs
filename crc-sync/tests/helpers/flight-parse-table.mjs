// The grammar tables of the fact tests (STATE-MODEL-PLAN-S1 Tasks 2-10; ruling R2: a grammar's test calls its own
// module's `parse`, no router), and a world holding one subject flight for the transitions that read other facts.
//
// parseTable(t, mod, rows, baseCtx?), one row: [text, want, ctx?]
//   text   what the controller typed; upper-cased and split on blanks as the router will (Task 15)
//   want   { kind, args }          deep-equal to the parse
//          'CODE'                  a refusal with that code
//          { refusal: 'CODE', … }  a refusal whose keys include these
//   ctx    merged over fixtureCtx() and baseCtx: { subjectId, hat, world, lookups, now }
// The first word must match exactly one of the module's `tokens` (anchored regex sources), or the row fails: the router
// hands a module only words its tokens claim. Every input is deep-frozen. Every failing row is reported in one assertion.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './flight-kit.mjs';
import { fixtureCtx } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { isRefusal, REFUSALS } = require('../../src/flight/refusal.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');

const show = (x) => JSON.stringify(x);

function checkRow(mod, [text, want, rowCtx = {}], baseCtx) {
  const words = text.trim().toUpperCase().split(/\s+/);
  const claims = mod.tokens.filter(src => new RegExp(src).test(words[0]));
  if (claims.length !== 1) throw new Error(`first word ${words[0]} is claimed by ${claims.length} tokens (${claims.join(' ')})`);
  const ctx = deepFreeze({ ...fixtureCtx(), ...baseCtx, ...rowCtx });
  const got = mod.parse(deepFreeze(words), ctx);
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

/** Run a grammar module's parse table (see the head of this file). */
export function parseTable(t, mod, rows, baseCtx = {}) {
  const failures = [];
  rows.forEach((row, i) => {
    try {
      checkRow(mod, row, baseCtx);
    } catch (e) {
      failures.push(`${mod.fact} grammar row ${i} "${row[0]}": ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  if (t && typeof t.diagnostic === 'function') t.diagnostic(`${mod.fact} grammar: ${rows.length} rows`);
}

/**
 * A world with one flight `id` whose facts are `facts` ({ name: { state, values } }, version 0 each), and the ctx
 * members that name it: `{ subjectId: id, world }`.
 */
export function withFlight(facts, id = 'f1') {
  const world = emptyWorld();
  world.flights[id] = {
    kind: 'flight', id, callsign: 'TEST11', facts: Object.fromEntries(Object.entries(facts)
      .map(([name, f]) => [name, { state: f.state, values: f.values ?? {}, version: 0 }])),
  };
  return { subjectId: id, world };
}
