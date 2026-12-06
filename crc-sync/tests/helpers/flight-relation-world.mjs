// A world for the relation tests (STATE-MODEL-PLAN-S1 Task 10): five ACTIVE flights, one ENDED, two sharing a
// callsign, and two airspaces. Flights carry no facts (the relations read none), so the tests do not depend on the
// flight facts the other tasks register. relationTable(t, mod, rows) runs a relation machine's rows like factTable.
//   row: [cite, start, kind, args, want, ctx?]
//   start  null: create (kind must be the module's `creates`); else { state, values, parties } (version 0)
//   want   [state, valuesSubset?, parties?] | 'CODE' | { refusal: 'CODE', … }
//   ctx    merged over relationCtx()
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './flight-kit.mjs';
import { fixtureCtx } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { newFlight, newPlace } = require('../../src/flight/record.js');
const { PLACE_FACTS } = require('../../src/flight/facts/index.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');
const { createRelation, stepRelation } = require('../../src/flight/relation-kit.js');
const { isRefusal, REFUSALS } = require('../../src/flight/refusal.js');

const NO_FLIGHT_FACTS = { flight: {}, place: PLACE_FACTS };

/** f1 VIPER11 (F-16), f2 COBRA21, f3 HAWK31, f4 DEAD41 (ended), f5/f6 TWIN51; R-7201 (OPS uses, AP controls, joint
 *  use), W-1 (OPS uses, AP controls, not joint use, `releasedTo` as given), P-1 (no using agency). */
export function relationWorld({ released = null } = {}) {
  const w = emptyWorld();
  const fl = (id, callsign, over = {}) => {
    w.flights[id] = newFlight({ id, callsign, rules: 'IFR', aircraft: { type: 'F16', wake: 'L', military: true },
      beacon: `40${id.slice(1)}0`, ...over }, NO_FLIGHT_FACTS);
  };
  fl('f1', 'VIPER11'); fl('f2', 'COBRA21'); fl('f3', 'HAWK31'); fl('f4', 'DEAD41'); fl('f5', 'TWIN51'); fl('f6', 'TWIN51');
  w.flights.f4 = { ...w.flights.f4, life: { state: 'ENDED', reason: 'LANDED' } };
  w.flights.f2 = { ...w.flights.f2, bindings: { track: 't2' } };
  const area = (id, values, sua) => {
    const p = newPlace({ id, placeKind: 'airspace', facts: ['suaStatus'], values });
    if (sua) p.facts.suaStatus = { ...p.facts.suaStatus, ...sua };
    w.places[id] = p;
  };
  const base = { type: 'RESTRICTED', usingAgency: 'OPS', controllingAgency: 'AP', boundaryExempt: false };
  area('R-7201', { ...base, jointUse: true });
  area('W-1', { ...base, type: 'WARNING', jointUse: false },
    released ? { state: 'HOT', values: { releasedTo: released } } : { state: 'HOT', values: { releasedTo: null } });
  area('P-1', { ...base, type: 'PROHIBITED', usingAgency: null, controllingAgency: null, jointUse: false });
  return w;
}

/** fixtureCtx over relationWorld(), the strip's flight f1, acting as `hat`. */
export function relationCtx(over = {}) {
  return fixtureCtx({ world: relationWorld(), subjectId: 'f1', hat: 'LC', source: 'controller', ...over });
}

function checkWant(got, want) {
  if (typeof want === 'string') {
    if (!Object.hasOwn(REFUSALS, want)) throw new Error(`unknown refusal code ${want}`);
    if (!isRefusal(got) || got.refusal !== want) throw new Error(`expected ${want}, got ${JSON.stringify(got)}`);
    return;
  }
  if (!Array.isArray(want)) {
    if (!isRefusal(got)) throw new Error(`expected refusal ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    for (const [k, v] of Object.entries(want)) assert.deepStrictEqual(got[k], v, `refusal key ${k}`);
    return;
  }
  const [state, subset = {}, parties] = want;
  if (isRefusal(got)) throw new Error(`expected ${state}, got refusal ${JSON.stringify(got)}`);
  if (got.state !== state) throw new Error(`expected ${state}, got ${got.state} ${JSON.stringify(got.values)}`);
  for (const [k, v] of Object.entries(subset)) assert.deepStrictEqual(got.values[k], v, `values.${k}`);
  if (parties) assert.deepStrictEqual(got.parties, parties, 'parties');
}

/** Run a relation module's rows (see the head of this file); every failing row in one assertion. */
export function relationTable(t, mod, rows) {
  rows.forEach((row, i) => {
    if (typeof row[0] !== 'string' || !row[0].trim()) throw new Error(`${mod.kind} row ${i} (${row[2]}): no cite`);
  });
  const failures = [];
  rows.forEach(([cite, start, kind, args = {}, want, rowCtx = {}], i) => {
    try {
      const ctx = deepFreeze(relationCtx(rowCtx));
      const a = deepFreeze(structuredClone(args));
      const got = start === null
        ? createRelation(mod, 'x1', kind, a, ctx)
        : stepRelation(mod, deepFreeze({ id: 'x1', kind: mod.kind, version: 0, values: {}, ...structuredClone(start) }), kind, a, ctx);
      checkWant(got, want);
      if (!isRefusal(got) && start !== null && got.version !== 1) throw new Error(`version ${got.version}, want 1`);
    } catch (e) {
      failures.push(`${mod.kind} row ${i} ${kind} (${cite}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  if (t && typeof t.diagnostic === 'function') t.diagnostic(`${mod.kind}: ${rows.length} rows`);
}
