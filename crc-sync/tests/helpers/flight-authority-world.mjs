// The world and table of the authority tests (STATE-MODEL-PLAN-S1 Task 12; docs/wip/DES-STATE-MODEL.md §5.6). Flights
// f1 (the strip's), f2 and f3 carry every flight fact at its initial (control NONE, surface PARKED) unless the setup
// names a fact: `{ f1: { control: ['HELD', { holder: 'AP' }] } }` sets that fact's state and merges the values over
// its initial values. Places: the runway end LTAG/05 (releaseSwitch), the runway LTAG/05-23 (runwayStatus), the
// restricted area R-7201 (using agency OPS, controlling agency AP) and P-1 (no using agency), both suaStatus.
//
// authorityTable(t, rows), one row: [cite, name, setup, input, want, lookups?]
//   setup    { f1?, f2?, f3?: { [fact]: [state, values?] }, ended?: [flightId], requests?: [Request],
//              relations?: [Relation] }
//   input    an Input (shared shapes); see fact(), rel(), answer() below
//   want     null (may) | 'CODE' | { refusal: 'CODE', … } (every key deep-equal)
//   lookups  merged over fixtureLookups() (helpers/flight-lookups.mjs)
// The subject handed to may() is the record input.subjectId names. A row without a cite throws before any row runs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './flight-kit.mjs';
import { fixtureCtx, fixtureLookups } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { newFlight, newPlace } = require('../../src/flight/record.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');
const { openRequest } = require('../../src/flight/requests.js');
const { REFUSALS, isRefusal } = require('../../src/flight/refusal.js');
const { may } = require('../../src/flight/authority.js');

const FLIGHTS = ['f1', 'f2', 'f3'];

function withFacts(fl, spec = {}) {
  const facts = { ...fl.facts };
  for (const [name, [state, values = {}]] of Object.entries(spec)) {
    if (!Object.hasOwn(facts, name)) throw new Error(`setup: ${fl.id} has no fact ${name}`);
    facts[name] = { state, values: { ...facts[name].values, ...structuredClone(values) }, version: 0 };
  }
  return { ...fl, facts };
}

/** The world of one row (see the head of this file). */
export function authorityWorld(setup = {}) {
  const w = emptyWorld();
  for (const id of FLIGHTS) {
    const fl = newFlight({ id, callsign: `CS${id.toUpperCase()}`, rules: 'IFR', init: { surface: { airborne: false } } });
    w.flights[id] = withFacts(fl, setup[id]);
  }
  for (const id of setup.ended ?? []) w.flights[id] = { ...w.flights[id], life: { state: 'ENDED', reason: 'JOINED' } };
  w.places['LTAG/05'] = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
  w.places['LTAG/05-23'] = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] },
    facts: ['runwayStatus'] });
  const area = { type: 'RESTRICTED', usingAgency: 'OPS', controllingAgency: 'AP', jointUse: true, boundaryExempt: false };
  w.places['R-7201'] = newPlace({ id: 'R-7201', placeKind: 'airspace', values: area, facts: ['suaStatus'] });
  w.places['P-1'] = newPlace({ id: 'P-1', placeKind: 'airspace', facts: ['suaStatus'],
    values: { ...area, type: 'PROHIBITED', usingAgency: null, controllingAgency: null, jointUse: false } });
  for (const r of setup.requests ?? []) w.requests[r.id] = r;
  for (const r of setup.relations ?? []) w.relations[r.id] = r;
  return w;
}

/** A controller's fact input on `subjectId` (default the strip's flight f1), acting as `hat`. */
export const fact = (hat, factName, kind, args = {}, extra = {}) => ({ source: 'controller', hat, sessionHats: [hat],
  subjectId: 'f1', fact: factName, kind, args, ...extra });
/** A controller's relation input on f1; `relationId` names an existing relation, none creates. */
export const rel = (hat, relation, kind, args = {}, extra = {}) => ({ source: 'controller', hat, sessionHats: [hat],
  subjectId: 'f1', relation, kind, args, ...extra });
/** A controller's answer to request `requestId`. */
export const answer = (hat, requestId, ans = 'grant', extra = {}) => ({ source: 'controller', hat, sessionHats: [hat],
  answer: ans, requestId, args: {}, ...extra });

/** An open request on f1's `factName` from `from` to `to` (a handoff offer when the fact is control). */
export function request(id, from, to, { factName = 'control', kind = 'agree', state = 'OPEN', subjectId = 'f1' } = {}) {
  const r = openRequest({ id, subjectId, fact: factName, transition: { kind, args: {} }, from, to, basedOnVersion: 0 });
  return { ...r, state };
}

export const CONTROL_EMPTY = Object.freeze({ holder: null, receiving: null, route: null, trigger: null, restrictions: null,
  released: false, altAtAgree: null, movedVia: null, outside: null });
export const held = (holder) => ['HELD', { holder }];
/** TRANSFER_AGREED from `holder` to `receiving` ({ position } | { outside }) along `route`, its trigger the route's. */
export const agreed = (holder, receiving, route, trigger = route ? route.controlAt : 'IN_AIRSPACE') => ['TRANSFER_AGREED',
  { holder, receiving, route: route ? structuredClone(route) : null, trigger: structuredClone(trigger) }];

function checkWant(got, want) {
  if (want === null) {
    if (got !== null) throw new Error(`expected null (may), got ${JSON.stringify(got)}`);
    return;
  }
  if (typeof want === 'string') {
    if (!Object.hasOwn(REFUSALS, want)) throw new Error(`want names an unknown refusal code ${want}`);
    if (!isRefusal(got) || got.refusal !== want) throw new Error(`expected ${want}, got ${JSON.stringify(got)}`);
    return;
  }
  if (!isRefusal(got)) throw new Error(`expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  for (const [k, v] of Object.entries(want)) assert.deepStrictEqual(got[k], v, `refusal key ${k}: got ${JSON.stringify(got)}`);
}

/** Run the rows (see the head of this file); every failing row in one assertion. */
export function authorityTable(t, rows) {
  rows.forEach((row, i) => {
    if (typeof row[0] !== 'string' || !row[0].trim()) throw new Error(`authority row ${i} (${row[1]}): no cite`);
  });
  const failures = [];
  rows.forEach(([cite, name, setup, input, want, lookups = {}], i) => {
    try {
      const world = deepFreeze(authorityWorld(setup));
      const ctx = deepFreeze(fixtureCtx({ world, lookups: fixtureLookups(lookups) }));
      const id = input.subjectId ?? 'f1';
      const subject = world.flights[id] ?? world.places[id] ?? null;
      checkWant(may(deepFreeze(structuredClone(input)), subject, world, ctx), want);
    } catch (e) {
      failures.push(`row ${i} ${name} (${cite}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  if (t && typeof t.diagnostic === 'function') t.diagnostic(`authority: ${rows.length} rows`);
}
