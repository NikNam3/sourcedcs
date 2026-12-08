// The world and table of the effects and runway-check tests (STATE-MODEL-PLAN-S1 Task 13; docs/wip/DES-STATE-MODEL.md
// §5.3). Flights f1 (the strip's), f2 and f3 (callsigns CSF1..CSF3) carry every flight fact at its initial (IFR,
// control NONE, surface PARKED) unless the setup names a fact: `{ f1: { control: ['HELD', { holder: 'LC' }] } }` sets
// that fact's state and merges the values over its initial values. The place R-7201 is a restricted area (using agency
// OPS, controlling agency AP) with suaStatus; R-2 another one. The runway ends LTAG/05 and LTAG/23 carry their release
// switch, AUTO unless `switches` names it (flight-engine-world.mjs withRunwayEnds).
//   setup   { f1?, f2?, f3?: { [fact]: [state, values?] }, ended?: [flightId], requests?: [Request],
//             relations?: [Relation], switches?: { [end]: 'AUTO'|'REQUIRED' } }
// The world is the one AFTER the change (effectsOf reads it so); a change's `to` is the world's fact (or relation),
// `from` is given or, for a fact, the same fact one version back.
//
// effectsTable(t, rows), one row: [cite, rowId, name, setup, change, want, lookups?, ctxOver?]
//   change  a fact change { subjectId?, fact, kind, args?, from?: [state, values?], source?, hat? } or a relation
//           change { subjectId?, relation, relationId, kind, args?, from: Relation|null, source?, hat? }
//   want    the Derived list, each without its `row` and `cite` (the table checks every one carries `row === rowId`
//           and a non-empty cite)
// A row without a cite throws before any row runs; every failing row is reported in one assertion.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './flight-kit.mjs';
import { fixtureCtx, fixtureLookups } from './flight-lookups.mjs';
import { withRunwayEnds } from './flight-engine-world.mjs';

const require = createRequire(import.meta.url);
const { newFlight, newPlace } = require('../../src/flight/record.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');
const { effectsOf } = require('../../src/flight/effects/index.js');

const FLIGHTS = ['f1', 'f2', 'f3'];

function withFacts(fl, spec = {}) {
  const facts = { ...fl.facts };
  for (const [name, [state, values = {}]] of Object.entries(spec)) {
    if (!Object.hasOwn(facts, name)) throw new Error(`setup: ${fl.id} has no fact ${name}`);
    facts[name] = { state, values: { ...facts[name].values, ...structuredClone(values) }, version: 3 };
  }
  return { ...fl, facts };
}

/** The world of one row (see the head of this file). */
export function effectsWorld(setup = {}) {
  const w = emptyWorld();
  for (const id of FLIGHTS) {
    const fl = newFlight({ id, callsign: `CS${id.toUpperCase()}`, rules: 'IFR', beacon: `400${id.slice(1)}`,
      aircraft: { type: 'F16', wake: 'L', military: true }, init: { surface: { airborne: false } } });
    w.flights[id] = withFacts({ ...fl, bindings: { track: `t${id.slice(1)}` } }, setup[id]);
  }
  for (const id of setup.ended ?? []) w.flights[id] = { ...w.flights[id], life: { state: 'ENDED', reason: 'JOINED', lead: 'f1' } };
  const area = { type: 'RESTRICTED', usingAgency: 'OPS', controllingAgency: 'AP', jointUse: false, boundaryExempt: false };
  w.places['R-7201'] = newPlace({ id: 'R-7201', placeKind: 'airspace', values: area, facts: ['suaStatus'] });
  w.places['R-2'] = newPlace({ id: 'R-2', placeKind: 'airspace', values: area, facts: ['suaStatus'] });
  withRunwayEnds(w, setup.switches);
  for (const r of setup.requests ?? []) w.requests[r.id] = r;
  for (const r of setup.relations ?? []) w.relations[r.id] = r;
  return w;
}

/** The change of a row, read against its world (see the head of this file). */
export function changeOf(world, spec) {
  const { subjectId = 'f1', kind, args = {}, source = 'controller', hat = null } = spec;
  const input = { source, hat, sessionHats: hat ? [hat] : undefined, subjectId, kind, args };
  if (spec.relation !== undefined) {
    const to = world.relations[spec.relationId];
    if (!to) throw new Error(`change: no relation ${spec.relationId} in the world`);
    return { subjectId, relation: spec.relation, kind, args, from: spec.from ?? null, to,
      input: { ...input, relation: spec.relation, relationId: spec.from ? spec.relationId : undefined } };
  }
  const record = world.flights[subjectId] ?? world.places[subjectId];
  const to = record.facts[spec.fact];
  const from = spec.from
    ? { state: spec.from[0], values: { ...to.values, ...structuredClone(spec.from[1] ?? {}) }, version: to.version - 1 }
    : { ...to, version: to.version - 1 };
  return { subjectId, fact: spec.fact, kind, args, from, to, input: { ...input, fact: spec.fact } };
}

/** A relation record of a test world. */
export const relation = (id, kind, state, parties, values = {}, version = 1) => ({ id, kind, state, parties, values, version });

/** An effect's fact input. */
export const eff = (fact, kind, args = {}, subjectId = 'f1') => ({ input: { source: 'effect', subjectId, fact, kind, args } });
/** An effect's relation input on an existing relation. */
export const effRel = (relationKind, relationId, kind, args, subjectId = 'f1') => ({ input: { source: 'effect', subjectId,
  relation: relationKind, relationId, kind, args } });

function checkRow([, rowId, , setup, spec, want, lookups = {}, ctxOver = {}]) {
  const world = deepFreeze(effectsWorld(setup));
  const change = deepFreeze(changeOf(world, spec));
  const ctx = deepFreeze(fixtureCtx({ world, lookups: fixtureLookups(lookups), now: 5000, ...ctxOver }));
  const got = effectsOf(change, world, ctx);
  if (!Array.isArray(got)) throw new Error(`effectsOf answered ${JSON.stringify(got)}, not a list`);
  for (const d of got) {
    if (d.row !== rowId) throw new Error(`a derived carries row ${d.row}, want ${rowId}: ${JSON.stringify(d)}`);
    if (typeof d.cite !== 'string' || !d.cite.trim()) throw new Error(`a derived has no cite: ${JSON.stringify(d)}`);
  }
  assert.deepStrictEqual(got.map(({ row, cite, ...d }) => d), want);
}

/** Run the rows (see the head of this file). */
export function effectsTable(t, rows) {
  rows.forEach((row, i) => {
    if (typeof row[0] !== 'string' || !row[0].trim()) throw new Error(`effects row ${i} (${row[2]}): no cite`);
  });
  const failures = [];
  rows.forEach((row, i) => {
    try {
      checkRow(row);
    } catch (e) {
      failures.push(`row ${i} [${row[1]}] ${row[2]} (${row[0]}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  if (t && typeof t.diagnostic === 'function') t.diagnostic(`effects: ${rows.length} rows`);
}
