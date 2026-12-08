// The world, inputs and runners of the engine tests (STATE-MODEL-PLAN-S1 Task 14; docs/wip/DES-STATE-MODEL.md §5.1,
// §5.3, §5.4, §7). Flights f1, f2, f3 (callsigns CSF1..CSF3, IFR) carry every flight fact at its initial (control NONE,
// surface PARKED) unless the setup names a fact: `{ f1: { control: ['HELD', { holder: 'AP' }, 3] } }` sets that fact's
// state, merges the values over its initial values and sets its version (default 0). The place R-7201 is a restricted
// area (using agency OPS, controlling agency AP). The runway ends LTAG/05 and LTAG/23 are places with their release
// switch, AUTO unless `switches` names it (as the store makes every end, store/places.js; world-reads.js reads them).
//   setup   { f1?, f2?, f3?: { [fact]: [state, values?, version?] }, military?: [flightId], ended?: [flightId],
//             requests?: [Request], relations?: [Relation], switches?: { [end]: 'AUTO'|'REQUIRED'|null } }
// Every runner deep-freezes the world and the input it hands to apply/undo, so the engine cannot change either.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './flight-kit.mjs';
import { fixtureCtx, fixtureLookups } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { newFlight, newPlace } = require('../../src/flight/record.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');
const { isRefusal } = require('../../src/flight/refusal.js');
const { apply, recheck } = require('../../src/flight/engine/apply.js');
const { undo } = require('../../src/flight/engine/undo.js');

const FLIGHTS = ['f1', 'f2', 'f3'];
const ENDS = ['LTAG/05', 'LTAG/23'];

/**
 * Put the runway-end places of `ends` (default LTAG/05, LTAG/23) into `w`, each switch AUTO or as `switches` names it
 * (null: no place for that end).
 * @returns {object} w
 */
export function withRunwayEnds(w, switches = {}, ends = ENDS) {
  for (const end of [...new Set([...ends, ...Object.keys(switches)])]) {
    if (switches[end] === null) { delete w.places[end]; continue; }  // null: no such place (no switch known)
    w.places[end] = newPlace({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
    if (switches[end] !== undefined) w.places[end].facts.releaseSwitch.state = switches[end];
  }
  return w;
}

function withFacts(fl, spec = {}) {
  const facts = { ...fl.facts };
  for (const [name, [state, values = {}, version = 0]] of Object.entries(spec)) {
    if (!Object.hasOwn(facts, name)) throw new Error(`setup: ${fl.id} has no fact ${name}`);
    facts[name] = { state, values: { ...facts[name].values, ...structuredClone(values) }, version };
  }
  return { ...fl, facts };
}

/** The world of a test (see the head of this file). */
export function engineWorld(setup = {}) {
  const w = emptyWorld();
  for (const id of FLIGHTS) {
    const fl = newFlight({ id, callsign: `CS${id.toUpperCase()}`, rules: 'IFR', beacon: `400${id.slice(1)}`,
      aircraft: { type: 'F16', wake: 'L', military: (setup.military ?? []).includes(id) }, init: { surface: { airborne: false } } });
    w.flights[id] = withFacts(fl, setup[id]);
  }
  for (const id of setup.ended ?? []) w.flights[id] = { ...w.flights[id], life: { state: 'ENDED', reason: 'JOINED', lead: 'f1' } };
  const area = { type: 'RESTRICTED', usingAgency: 'OPS', controllingAgency: 'AP', jointUse: false, boundaryExempt: false };
  w.places['R-7201'] = newPlace({ id: 'R-7201', placeKind: 'airspace', values: area, facts: ['suaStatus'] });
  withRunwayEnds(w, setup.switches);
  for (const r of setup.requests ?? []) w.requests[r.id] = r;
  for (const r of setup.relations ?? []) w.relations[r.id] = r;
  return w;
}

/**
 * A test's ctx: the Incirlik lookups with `over` merged, mission time `now`, one id counter for the whole test from 100
 * (so a split's new record never takes the id of a fixture flight f1..f3).
 */
export function engineCtx(over = {}, now = 1000) {
  let n = 100;
  return fixtureCtx({ lookups: fixtureLookups(over), now, nextId: (prefix) => `${prefix}${++n}` });
}

const hatsOf = (hats) => (Array.isArray(hats) ? hats : [hats]);

/** A controller's fact entry on `subjectId`, based on the fact's version in `world` (as the client would send it). */
export function entry(world, hats, subjectId, fact, kind, args = {}, extra = {}) {
  const [hat] = hatsOf(hats);
  const record = world.flights[subjectId] ?? world.places[subjectId];
  return { source: 'controller', hat, sessionHats: hatsOf(hats), subjectId, fact, kind, args,
    basedOnVersion: record.facts[fact].version, ...extra };
}

/** A controller's relation entry on the strip's flight; `relationId` names an existing relation, none creates one. */
export function relEntry(world, hats, subjectId, relation, kind, args = {}, relationId = undefined) {
  const [hat] = hatsOf(hats);
  const input = { source: 'controller', hat, sessionHats: hatsOf(hats), subjectId, relation, kind, args };
  return relationId === undefined ? input : { ...input, relationId, basedOnVersion: world.relations[relationId].version };
}

/** A world event. */
export const event = (subjectId, fact, kind, args = {}) => ({ source: 'world', subjectId, fact, kind, args });

/** A controller's answer to a request. */
export const answer = (hats, requestId, ans = 'grant', args = {}) => ({ source: 'controller', hat: hatsOf(hats)[0],
  sessionHats: hatsOf(hats), answer: ans, requestId, args });

/** apply, which must not refuse: answers `{ world, item }`. */
export function step(world, input, ctx, deps) {
  const got = apply(deepFreeze(world), deepFreeze(structuredClone(input)), ctx, deps);
  if (isRefusal(got)) assert.fail(`refused ${JSON.stringify(got)} for ${JSON.stringify(input)}`);
  return got;
}

/** apply, which must refuse with `code`; the world must come back unchanged (the refusal is answered). */
export function refused(world, input, ctx, code, deps) {
  const before = structuredClone(deepFreeze(world));
  const got = apply(world, deepFreeze(structuredClone(input)), ctx, deps);
  assert.ok(isRefusal(got), `expected ${code}, got ${JSON.stringify(got && got.item ? got.item : got)}`);
  assert.equal(got.refusal, code, JSON.stringify(got));
  assert.deepStrictEqual(world, before);
  return got;
}

/** undo, which must not refuse. */
export function undoStep(world, item, hat, ctx) {
  const got = undo(deepFreeze(world), deepFreeze(item), hat, ctx);
  if (isRefusal(got)) assert.fail(`undo refused ${JSON.stringify(got)}`);
  return got;
}

/** recheck (steps 7-9 alone), deep-frozen. */
export const recheckStep = (world, ids, ctx) => recheck(deepFreeze(world), ids, ctx);

/** The only open request of the world, failing unless there is exactly one. */
export function onlyOpen(world) {
  const open = Object.values(world.requests).filter(r => ['OPEN', 'STANDING_BY'].includes(r.state));
  assert.equal(open.length, 1, `open requests: ${JSON.stringify(open)}`);
  return open[0];
}

/** The refs of an item's changes, as short strings (`fact f1 control`, `request r1`, …). */
export const refsOf = (item) => item.changes.map(({ ref }) => [ref.type, ref.subjectId ?? ref.id, ref.fact].filter(Boolean).join(' '));

/** A state and values subset of a fact. */
export function factIs(world, id, fact, state, subset = {}) {
  const f = world.flights[id].facts[fact];
  assert.equal(f.state, state, `${id}.${fact}: ${JSON.stringify(f)}`);
  for (const [k, v] of Object.entries(subset)) assert.deepStrictEqual(f.values[k], v, `${id}.${fact}.${k}: ${JSON.stringify(f.values)}`);
}

/**
 * The world without version numbers (fact and relation versions, request basedOnVersion): what undo must bring back,
 * since versions only grow (ruling M16).
 */
export function contentOf(world) {
  const flight = (f) => ({ ...f, facts: Object.fromEntries(Object.entries(f.facts).map(([k, { state, values }]) => [k, { state, values }])) });
  const strip = (table, fn) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, fn(v)]));
  return { flights: strip(world.flights, flight), places: strip(world.places, flight),
    relations: strip(world.relations, ({ version, ...r }) => r), requests: strip(world.requests, ({ basedOnVersion, ...r }) => r) };
}
