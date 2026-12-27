'use strict';

// A record on disk (docs/wip/DES-STATE-MODEL.md §5.9; STATE-MODEL-PLAN-S1 Task 1). Each fact persists its own shape
// with its module's persist.version, `{ v, state, values, version }`:
//   - a flight's or a ship aircraft's fact missing on disk starts at its initial state, version 0 (adding a fact needs no migration);
//     a place keeps the facts it was made with, so nothing is added to a place on read;
//   - an older `v` runs the fact's migrate steps v -> v+1 -> ... (a missing step is an error);
//   - a newer `v`, an unknown fact, an unknown key anywhere, or a state the fact's check refuses is an error naming
//     it: start-up stops with the file and the reason (ADR 0095's strictness, kept for the rest).
// writeRecord answers a JSON-ready plain object (the store, stage 2, does the I/O); readRecord takes that object and
// answers the record or `{ error }`, never a throw.

const { checkNext, initialOf } = require('./fact-kit.js');
const shape = require('./record-shape.js');
const { valuesProblem } = require('./ship-aircraft/record.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isNullableString = (x) => x === null || typeof x === 'string';
const isText = (x) => typeof x === 'string' && x.length > 0;
/** A binding names a track, unit, voice unit or group by its id: a name or a number (DCS unit ids are numbers). */
const copy = (x) => JSON.parse(JSON.stringify(x));

class ReadError extends Error {}
const fail = (msg) => { throw new ReadError(msg); };

/** Fail unless `obj`'s keys are within `allowed` and include `required`. */
function keysOf(where, obj, allowed, required = allowed) {
  if (!isPlain(obj)) fail(`${where} is not an object`);
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) fail(`${where}: unknown key ${k}`);
  for (const k of required) if (!Object.hasOwn(obj, k)) fail(`${where}: missing key ${k}`);
}

/**
 * The record as a JSON-ready object.
 * @throws on a fact no registry knows (a programming error: such a record was never made by newFlight/newPlace)
 */
function writeRecord(record, registry = shape.REGISTRY) {
  const mods = registry[record.kind];
  const facts = {};
  for (const [name, fact] of Object.entries(record.facts)) {
    if (!Object.hasOwn(mods, name)) throw new Error(`writeRecord ${record.id}: unknown fact ${name}`);
    facts[name] = { v: mods[name].persist.version, state: fact.state, values: fact.values, version: fact.version };
  }
  return copy({ ...record, facts });
}

/**
 * A fact as a kept undo item holds it: without the version of its shape. One the fact does not take as it is comes from an older crc-sync and
 * goes through the migrate steps; one that fits at none of them stays as it was.
 */
function migrateKept(registry, name, fact) {
  const mod = registry.flight[name] ?? registry.place[name];
  if (!mod || !isPlain(fact) || !isPlain(fact.values) || checkNext(mod, fact) === null) return fact;
  for (let from = mod.persist.version - 1; from >= 1; from -= 1) {
    try {
      let next = { state: fact.state, values: fact.values };
      for (let v = from; v < mod.persist.version; v += 1) next = mod.persist.migrate[v](next);
      if (!checkNext(mod, next)) return { ...fact, state: next.state, values: next.values };
    } catch { /* not of that version */ }
  }
  return fact;
}

/** A kept undo item with the facts of an older crc-sync in today's shape: an undo writes them back. */
function readItem(item, registry = shape.REGISTRY) {
  const whole = (ref, value) => {
    if (value === null || value === undefined) return value;
    if (ref.type === 'fact') return migrateKept(registry, ref.fact, value);
    if (ref.type !== 'record' || !isPlain(value.facts)) return value;
    return { ...value, facts: Object.fromEntries(Object.entries(value.facts).map(([name, f]) => [name, migrateKept(registry, name, f)])) };
  };
  return { ...item, changes: item.changes.map(c => ({ ...c, from: whole(c.ref, c.from), to: whole(c.ref, c.to) })) };
}

/** One stored fact, migrated and checked: the Fact. */
function readFact(name, mod, stored) {
  keysOf(name, stored, shape.STORED_FACT_KEYS);
  const { v, version } = stored;
  if (!Number.isInteger(v) || v < 1) fail(`${name}: v must be an integer >= 1, not ${JSON.stringify(v)}`);
  if (v > mod.persist.version) fail(`${name}: stored version ${v} is newer than this crc-sync's ${mod.persist.version}`);
  if (!Number.isInteger(version) || version < 0) fail(`${name}: version must be an integer >= 0, not ${JSON.stringify(version)}`);
  let next = { state: stored.state, values: stored.values };
  for (let from = v; from < mod.persist.version; from++) {
    const step = mod.persist.migrate && mod.persist.migrate[from];
    if (!step) fail(`${name}: no migration from version ${from}`);
    next = step(next);
  }
  const reason = checkNext(mod, next);
  if (reason) fail(`${name}: ${reason}`);
  return { state: next.state, values: next.values, version };
}

function readFlightFields(json) {
  keysOf('aircraft', json.aircraft, shape.AIRCRAFT_KEYS);
  if (typeof json.aircraft.military !== 'boolean') fail('aircraft: military is not a boolean');
  for (const k of ['type', 'wake', 'equipment']) if (!isNullableString(json.aircraft[k])) fail(`aircraft: ${k} is not a string or null`);
  if (typeof json.callsign !== 'string' || !json.callsign) fail('callsign is not a non-empty string');
  if (!isNullableString(json.beacon)) fail('beacon is not a string or null');
  if (!isNullableString(json.planRef)) fail('planRef is not a string or null');
  keysOf('bindings', json.bindings, shape.BINDING_KEYS, []);
  const bindingsBad = shape.bindingsProblem(json.bindings);
  if (bindingsBad) fail(`bindings: ${bindingsBad}`);
  readLife(json);
}

function readLife(json) {
  keysOf('life', json.life, shape.LIFE_KEYS, ['state']);
  if (!shape.LIFE_STATES.includes(json.life.state)) fail(`life: unknown state ${json.life.state}`);
  for (const k of ['reason', 'lead']) if (Object.hasOwn(json.life, k) && !isText(json.life[k])) fail(`life: ${k} is not a non-empty string`);
}

function readPlaceFields(json) {
  if (!shape.PLACE_KINDS.includes(json.placeKind)) fail(`unknown placeKind ${json.placeKind}`);
  const problem = shape.placeValuesProblem(json.placeKind, json.values);
  if (problem) fail(problem);
  if (json.binding !== null && !isPlain(json.binding)) fail('binding is not an object or null');
  if (json.position !== null && !isPlain(json.position)) fail('position is not an object or null');
}

function readShipAircraftFields(json) {
  const problem = valuesProblem(json);
  if (problem) fail(problem);
  readLife(json);
}

/** By a record's kind: its keys, the check of its own fields, and whether it carries every fact of its kind. */
const KINDS = Object.freeze({
  flight: { keys: shape.FLIGHT_KEYS, readFields: readFlightFields, hasAll: true },
  place: { keys: shape.PLACE_KEYS, readFields: readPlaceFields, hasAll: false },
  shipAircraft: { keys: shape.SHIP_AIRCRAFT_KEYS, readFields: readShipAircraftFields, hasAll: true },
});

function read(json, registry) {
  if (!isPlain(json)) fail('record: not an object');
  if (typeof json.kind !== 'string' || !Object.hasOwn(KINDS, json.kind)) fail(`record: unknown kind ${json.kind}`);
  const { keys, readFields, hasAll } = KINDS[json.kind];
  const where = `record ${typeof json.id === 'string' ? json.id : '?'}`;
  try {
    keysOf('record', json, keys);
    if (typeof json.id !== 'string' || !json.id) fail('id is not a non-empty string');
    readFields(json);
    if (!isPlain(json.facts)) fail('facts is not an object');
    const mods = registry[json.kind];
    const facts = {};
    for (const [name, stored] of Object.entries(json.facts)) {
      if (!Object.hasOwn(mods, name)) fail(`unknown fact ${name}`);
      if (json.kind === 'place') {
        const wrong = shape.placeFactProblem(json.placeKind, name, mods[name]);
        if (wrong) fail(wrong);
      }
      try {
        facts[name] = readFact(name, mods[name], stored);
      } catch (e) {
        if (e instanceof ReadError) throw e;
        fail(`${name}: unreadable: ${e.message}`);   // a migrate step or check that threw
      }
    }
    if (hasAll) {
      for (const [name, mod] of Object.entries(mods)) {
        if (Object.hasOwn(facts, name)) continue;
        if (mod.initialNeeds) fail(`${name}: missing on disk, its initial needs ${mod.initialNeeds.join(', ')}`);
        try {
          facts[name] = { ...initialOf(mod), version: 0 };
        } catch (e) {
          fail(`${name}: missing on disk, its initial failed: ${e.message}`);
        }
      }
    }
    return copy({ ...json, facts });
  } catch (e) {
    throw new ReadError(`${where}: ${e instanceof ReadError ? '' : 'unreadable: '}${e.message}`);
  }
}

/**
 * A record read back from writeRecord's object.
 * @returns {object | { error: string }} the Flight, Place or ShipAircraft, or the reason it cannot be read
 */
function readRecord(json, registry = shape.REGISTRY) {
  try {
    return read(json, registry);
  } catch (e) {
    return { error: e instanceof ReadError ? e.message : `record: unreadable: ${e.message}` };
  }
}

module.exports = { writeRecord, readRecord, readItem };
