'use strict';

// The world and the fake track of a scenario (STATE-MODEL-PLAN-S1 Task 16; H211; docs/wip/DES-STATE-MODEL.md §5.9).
//   flights  [{ id, callsign, rules, aircraft?, beacon?, planRef?, control?, surface?, facts? }]
//            control   the holder's Position id (HELD by it), or null / absent (NONE)
//            surface   'PARKED' or 'AIRBORNE' (the initial's two states); any other state goes through `facts`
//            facts     { [fact]: [state, values?] }: the fact in that state, values merged over its initial values,
//                      version 0, checked by the fact's own persist check (a walk starts mid-flight only on a valid
//                      record). Better still, reach a state by the entries a controller would type.
//            An id must not look like ctx.nextId's output (`f101`): the engine would refuse the collision.
//   track    { [flightId]: { airborne?, altFt?, aglFt?, turning?, finalNm?: { [runwayEnd]: nm }, passed?: [fix],
//              inClassA?, inSurfaceArea?, highAltApproach?, belowMissedAlt? } | null }: a step's update merges each
//            flight's keys over what it had; null removes the track. Lookups.track answers the Lookups shape (finalNm
//            and passed as functions); a key the scenario does not give stays absent (unknown, never a guess).
// A malformed scenario is a file error and throws.

const { newFlight, newPlace } = require('../record.js');
const { emptyWorld } = require('../engine/world.js');
const { FLIGHT_FACTS } = require('../facts/index.js');
const { checkNext } = require('../fact-kit.js');

const FLIGHT_KEYS = ['id', 'callsign', 'rules', 'aircraft', 'beacon', 'planRef', 'control', 'surface', 'facts'];
const TRACK_KEYS = ['airborne', 'altFt', 'aglFt', 'turning', 'finalNm', 'passed', 'inClassA', 'inSurfaceArea',
  'highAltApproach', 'belowMissedAlt'];
const NEXT_ID_LIKE = /^[a-z]+\d+$/;

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = (msg) => { throw new Error(`scenario: ${msg}`); };

function unknownKeys(where, obj, allowed) {
  const bad = Object.keys(obj).filter(k => !allowed.includes(k));
  if (bad.length) fail(`${where}: unknown key ${bad.join(', ')}`);
}

/** One flight of the scenario, its facts set (see the head of this file). */
function flightOf(spec) {
  if (!isPlain(spec)) fail('a flight is an object');
  unknownKeys(`flight ${spec.id}`, spec, FLIGHT_KEYS);
  if (typeof spec.id !== 'string' || NEXT_ID_LIKE.test(spec.id)) fail(`flight id ${JSON.stringify(spec.id)} is missing or looks like a generated id`);
  if (![undefined, 'PARKED', 'AIRBORNE'].includes(spec.surface)) fail(`flight ${spec.id}: surface ${spec.surface}: use facts for that state`);
  const init = { surface: { airborne: spec.surface === 'AIRBORNE' } };
  if (spec.control !== undefined && spec.control !== null) init.control = { holder: spec.control };
  const fl = newFlight({ id: spec.id, callsign: spec.callsign, rules: spec.rules, aircraft: spec.aircraft ?? {},
    beacon: spec.beacon ?? null, planRef: spec.planRef ?? null, init });
  const facts = { ...fl.facts };
  for (const [name, set] of Object.entries(spec.facts ?? {})) {
    if (!Object.hasOwn(FLIGHT_FACTS, name)) fail(`flight ${spec.id}: unknown fact ${name}`);
    if (!Array.isArray(set) || typeof set[0] !== 'string' || set.length > 2) fail(`flight ${spec.id}.${name}: [state, values?]`);
    const next = { state: set[0], values: { ...facts[name].values, ...structuredClone(set[1] ?? {}) } };
    const problem = checkNext(FLIGHT_FACTS[name], next);
    if (problem) fail(`flight ${spec.id}.${name}: ${problem}`);
    facts[name] = { ...next, version: 0 };
  }
  return { ...fl, facts };
}

const SWITCHES = ['AUTO', 'REQUIRED'];

/** The runway-end places of `ends` ({ [end]: switch }), each with its release switch (run.js head). */
function runwayEndsOf(world, ends) {
  if (!isPlain(ends)) fail('runwayEnds is { [runwayEnd]: "AUTO" | "REQUIRED" }');
  for (const [end, sw] of Object.entries(ends)) {
    if (!SWITCHES.includes(sw)) fail(`runwayEnds ${end}: ${JSON.stringify(sw)} is not AUTO or REQUIRED`);
    const place = newPlace({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
    place.facts.releaseSwitch.state = sw;
    world.places[end] = place;
  }
}

/** The world of the scenario's flights and runway ends. */
function worldOf(flights, ends = {}) {
  if (!Array.isArray(flights) || flights.length === 0) fail('flights is a non-empty list');
  const world = emptyWorld();
  runwayEndsOf(world, ends);
  for (const spec of flights) {
    if (Object.hasOwn(world.flights, spec.id)) fail(`flight ${spec.id} twice`);
    world.flights[spec.id] = flightOf(spec);
  }
  return world;
}

/** The track table after `update` (a new object; see the head of this file). */
function mergeTrack(tracks, update, world) {
  if (!isPlain(update)) fail('track is { [flightId]: {...} | null }');
  const out = { ...tracks };
  for (const [id, t] of Object.entries(update)) {
    if (!Object.hasOwn(world.flights, id)) fail(`track: unknown flight ${id}`);
    if (t === null) {
      delete out[id];
      continue;
    }
    if (!isPlain(t)) fail(`track ${id}: an object or null`);
    unknownKeys(`track ${id}`, t, TRACK_KEYS);
    out[id] = { ...out[id], ...structuredClone(t) };
  }
  return out;
}

/** The Lookups shape of one stored track, or null. */
function trackView(t) {
  if (!t) return null;
  const { finalNm, passed, ...rest } = t;
  const view = { ...rest };
  if (finalNm !== undefined) view.finalNm = (end) => (isPlain(finalNm) && Object.hasOwn(finalNm, end) ? finalNm[end] : null);
  if (passed !== undefined) view.passed = (fix) => Array.isArray(passed) && passed.includes(fix);
  return view;
}

/** The scenario's lookups with its fake track. */
const lookupsWith = (lookups, tracks) => ({ ...lookups, track: (id) => trackView(Object.hasOwn(tracks, id) ? tracks[id] : null) });

module.exports = { worldOf, mergeTrack, lookupsWith };
