'use strict';

// The world the engine works on (STATE-MODEL-PLAN-S1 shared shapes; ruling R1, Task 14): every flight, place and ship aircraft record,
// relation and request, keyed by id. Immutable: a change makes a new world, sharing what it did not touch.
//
// A ref names one thing an item changes (the shared Change shape): `{ type: 'fact', subjectId, fact }` (any
// record's fact), `{ type: 'life', subjectId }`, `{ type: 'link', subjectId }` (what a ship aircraft is tied to, its record.js), `{ type: 'squawk', subjectId }` (a flight's beacon before a clearance gives it another), `{ type: 'callsign', subjectId }` (a flight's, `{ callsign }`), `{ type: 'relation', id }`, `{ type: 'request', id }` and
// `{ type: 'record', subjectId }` (a whole flight or ship aircraft, made by the item). readRef answers the thing or null;
// writeRef puts a value there, and null removes a relation, request or record (undo of a creation).
//
// A draft is `{ world, changes }`, the item being built: put() writes through a ref and keeps one change per ref, its
// `from` the value before the item and its `to` the value now (whole snapshots, DES §7). A fact or life change on a
// record the same item made folds into that record's change, so undo removes the record with everything on it.

const { sameValues } = require('../facts/values-check.js');
const { linkOf } = require('../ship-aircraft/record.js');

/** The tables of records; the first two hold those that live and end. */
const TABLES = Object.freeze(['flights', 'shipAircraft', 'places']);

/** @returns {{ flights: {}, shipAircraft: {}, places: {}, relations: {}, requests: {} }} a new, empty world */
function emptyWorld() {
  return { flights: {}, shipAircraft: {}, places: {}, relations: {}, requests: {} };
}

const own = (table, id) => (typeof id === 'string' && table !== undefined && Object.hasOwn(table, id) ? table[id] : null);
/** The table that holds record `id`, or null. */
const tableOf = (world, id) => TABLES.find(t => own(world[t], id)) ?? null;

/** @returns {object|null} the flight, ship aircraft or place `id` */
function recordOf(world, id) {
  const table = tableOf(world, id);
  return table && world[table][id];
}

/** @returns {object|null} whatever `ref` names in `world` */
function readRef(world, ref) {
  switch (ref.type) {
    case 'fact': {
      const record = recordOf(world, ref.subjectId);
      return record && Object.hasOwn(record.facts, ref.fact) ? record.facts[ref.fact] : null;
    }
    case 'life': return recordOf(world, ref.subjectId)?.life ?? null;
    case 'link': { const aircraft = own(world.shipAircraft, ref.subjectId); return aircraft && linkOf(aircraft); }
    case 'callsign': { const flight = own(world.flights, ref.subjectId); return flight && { callsign: flight.callsign }; }
    case 'squawk': { const flight = own(world.flights, ref.subjectId); return flight && { beacon: flight.beacon }; }
    case 'relation': return own(world.relations, ref.id);
    case 'request': return own(world.requests, ref.id);
    case 'record': return recordOf(world, ref.subjectId);
    default: throw new Error(`readRef: unknown ref type ${ref.type}`);
  }
}

/** A copy of `world` with the keys of `patch` set in record `id`. */
function withRecord(world, id, patch) {
  const table = tableOf(world, id);
  if (!table) throw new Error(`writeRef: no record ${id}`);
  return { ...world, [table]: withEntry(world[table], id, { ...world[table][id], ...patch }) };
}

/** A copy of `table` with `id` set to `value`, or removed when `value` is null. */
function withEntry(table, id, value) {
  const out = { ...table };
  if (value === null) delete out[id];
  else out[id] = value;
  return out;
}

/**
 * @returns {object} a new world with `value` at `ref` (null removes a relation, request or record)
 * @throws on a fact or life of a record the world does not hold (a programming error)
 */
function writeRef(world, ref, value) {
  switch (ref.type) {
    case 'fact': {
      const facts = recordOf(world, ref.subjectId)?.facts;
      return withRecord(world, ref.subjectId, { facts: { ...facts, [ref.fact]: value } });
    }
    case 'life': return withRecord(world, ref.subjectId, { life: value });
    case 'link':
    case 'callsign':
    case 'squawk': return withRecord(world, ref.subjectId, value);
    case 'relation': return { ...world, relations: withEntry(world.relations, ref.id, value) };
    case 'request': return { ...world, requests: withEntry(world.requests, ref.id, value) };
    case 'record': {
      const table = value?.kind === 'shipAircraft' ? 'shipAircraft' : tableOf(world, ref.subjectId) ?? 'flights';
      return { ...world, [table]: withEntry(world[table] ?? {}, ref.subjectId, value) };
    }
    default: throw new Error(`writeRef: unknown ref type ${ref.type}`);
  }
}

/**
 * A new id from ctx.nextId for `table` (the world's flights, ship aircraft, relations or requests).
 * @throws when the id names something the table holds (overwriting it would lose it: ctx.nextId must be unique)
 */
function freshId(ctx, prefix, table) {
  const id = ctx.nextId(prefix);
  if (Object.hasOwn(table, id)) throw new Error(`ctx.nextId('${prefix}') answered ${id}, which the world already holds`);
  return id;
}

/** One string per ref, so an item keeps one change per thing. */
function keyOf(ref) {
  return ref.type === 'fact' ? `fact ${ref.subjectId} ${ref.fact}` : `${ref.type} ${ref.subjectId ?? ref.id}`;
}

/** @returns {{ world, changes: [] }} a draft on `world`, nothing changed yet */
const draftOf = (world) => ({ world, changes: [] });

/**
 * Write `value` at `ref` in the draft and record the change.
 * @returns {object} the new draft (the old one is untouched)
 */
function put(draft, ref, value) {
  const world = writeRef(draft.world, ref, value);
  const made = ['fact', 'life', 'link', 'callsign', 'squawk'].includes(ref.type) ? keyOf({ type: 'record', subjectId: ref.subjectId }) : null;
  const madeAt = made ? draft.changes.findIndex(c => c.key === made) : -1;
  const changes = [...draft.changes];
  if (madeAt >= 0) {
    changes[madeAt] = { ...changes[madeAt], to: recordOf(world, ref.subjectId) };
    return { world, changes };
  }
  const key = keyOf(ref);
  const at = changes.findIndex(c => c.key === key);
  if (at >= 0) changes[at] = { ...changes[at], to: value };
  else changes.push({ key, ref, from: readRef(draft.world, ref), to: value });
  return { world, changes };
}

/** The draft's changes as the item's Change list (shared shapes); a change that came back to its `from` is dropped. */
function changesOf(draft) {
  return draft.changes.filter(c => !sameValues(c.from, c.to)).map(({ ref, from, to }) => ({ ref, from, to }));
}

module.exports = { emptyWorld, recordOf, readRef, writeRef, freshId, keyOf, draftOf, put, changesOf };
