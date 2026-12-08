'use strict';

// The shapes flight-world.json's relations, requests, items, views, outbox and plan links must have on read
// (STATE-MODEL-PLAN-S2 Task 9, Review Focus 1; ADR 0095's strictness). Each check answers the reason a stored entry is
// wrong, or null; persist.js names the file. Records are read by record-io.js readRecord, places merged by places.js.
//   relation   `{ v, id, kind, state, parties, values, version }`: a registered kind (relations/index.js), `v` its
//              module's persist.version (no relation has a migration yet: an older or newer `v` stops start-up), a
//              state of the module, parties (relation-kit.js partiesProblem) naming records the file holds, the
//              module's persist check
//   request    requests.js's Request: its KEYS plus `state` (one of STATES), exactly what openRequest builds from it, on
//              a subject (and relation) the file holds
//   item       `{ id, at, source, hat, cause, changes }` (apply.js step 9): `h<n>`, mission ms, a source, the hat of a
//              controller's item (else null), a cause object, changes `{ ref, from, to }` whose ref is one of
//              world.js's five types with exactly its keys, from/to an object or null
//   views      views.js's marks, on a Facility of the directory and a flight the file holds
//   undoFloors `{ [subjectId]: n }` (retention.js): a flight or place the file holds, n an integer >= 1
//   outbox     `{ id: 'o<n>', ...entry }`; the entry's own shape is Task 11's (P6)
//   planLinks  `{ [planId]: { flightId, noted, acked, rerouted, consumed } }` (questions.md Q39): flightId a flight id
//              or null, noted/acked an object or null (ADR 0175 I2's version, Task 11's), rerouted/consumed booleans

const { RELATIONS } = require('../../flight/relations/index.js');
const { partiesProblem } = require('../../flight/relation-kit.js');
const { KEYS: REQUEST_KEYS, STATES: REQUEST_STATES, openRequest } = require('../../flight/requests.js');
const { storedMarksProblem } = require('./views.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x.length > 0;
const isVersion = (x) => Number.isInteger(x) && x >= 0;
const plainOrNull = (x) => x === null || isPlain(x);
const ID = Object.freeze({ flight: /^f[1-9][0-9]*$/, relation: /^rel[1-9][0-9]*$/, request: /^r[1-9][0-9]*$/,
  item: /^h[1-9][0-9]*$/, outbox: /^o[1-9][0-9]*$/ });

/** JSON with every object's keys sorted, for comparing shapes regardless of key order. */
function canon(x) {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`;
  if (isPlain(x)) return `{${Object.keys(x).sort().map(k => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}`;
  return JSON.stringify(x);
}

/** Why `obj`'s keys are not exactly `keys` (`optional` may be absent), or null. */
function keysProblem(obj, keys, optional = []) {
  if (!isPlain(obj)) return 'not an object';
  const stray = Object.keys(obj).find(k => !keys.includes(k) && !optional.includes(k));
  if (stray !== undefined) return `unknown key ${stray}`;
  const missing = keys.find(k => !Object.hasOwn(obj, k));
  return missing === undefined ? null : `missing key ${missing}`;
}

const RELATION_KEYS = Object.freeze(['v', 'id', 'kind', 'state', 'parties', 'values', 'version']);

/** @param {{ flights, places }} world the records already read */
function relationProblem(stored, world) {
  const keys = keysProblem(stored, RELATION_KEYS);
  if (keys) return keys;
  if (!Object.hasOwn(RELATIONS, stored.kind)) return `unknown relation kind ${JSON.stringify(stored.kind)}`;
  const mod = RELATIONS[stored.kind];
  if (!ID.relation.test(stored.id)) return `id ${JSON.stringify(stored.id)} is not rel<n>`;
  if (!Number.isInteger(stored.v) || stored.v < 1) return `v must be an integer >= 1, not ${JSON.stringify(stored.v)}`;
  if (stored.v > mod.persist.version) return `stored version ${stored.v} is newer than this crc-sync's ${mod.persist.version}`;
  if (stored.v < mod.persist.version) return `no migration from version ${stored.v}`;
  if (!mod.states.includes(stored.state)) return `unknown state ${stored.state}`;
  if (!isPlain(stored.values)) return 'values is not an object';
  if (!isVersion(stored.version)) return 'version must be an integer >= 0';
  const parties = partiesProblem(stored.parties);
  if (parties) return parties;
  const gone = stored.parties.find(p => (p.flightId !== undefined && !Object.hasOwn(world.flights, p.flightId))
    || (p.placeId !== undefined && !Object.hasOwn(world.places, p.placeId)));
  if (gone) return `a party names ${gone.flightId ?? gone.placeId}, which the file does not hold`;
  const reason = mod.persist.check({ state: stored.state, values: stored.values, parties: stored.parties });
  return reason === null || reason === undefined ? null : String(reason);
}

/** @param {{ flights, places, relations }} world the records and relations already read */
function requestProblem(stored, world) {
  const keys = keysProblem(stored, ['id', 'subjectId', 'transition', 'from', 'to', 'restrictions', 'basedOnVersion', 'state'],
    REQUEST_KEYS.filter(k => k === 'fact' || k === 'relation'));
  if (keys) return keys;
  if (!ID.request.test(stored.id)) return `id ${JSON.stringify(stored.id)} is not r<n>`;
  if (!REQUEST_STATES.includes(stored.state)) return `unknown state ${JSON.stringify(stored.state)}`;
  const { state, ...spec } = stored;
  let opened;
  try { opened = openRequest(spec); } catch (e) { return e.message; }
  if (canon({ ...opened, state }) !== canon(stored)) return 'not in the shape openRequest makes';
  if (!Object.hasOwn(world.flights, stored.subjectId) && !Object.hasOwn(world.places, stored.subjectId)) {
    return `subject ${stored.subjectId} is not a record the file holds`;
  }
  if (stored.relation && !Object.hasOwn(world.relations, stored.relation.id)) return `relation ${stored.relation.id} is not in the file`;
  return null;
}

const ITEM_KEYS = Object.freeze(['id', 'at', 'source', 'hat', 'cause', 'changes']);
const ITEM_SOURCES = Object.freeze(['controller', 'world', 'pilot']);
const REF_KEYS = Object.freeze({ fact: ['type', 'subjectId', 'fact'], life: ['type', 'subjectId'], relation: ['type', 'id'],
  request: ['type', 'id'], record: ['type', 'subjectId'] });

function changeProblem(c, i) {
  const keys = keysProblem(c, ['ref', 'from', 'to']);
  if (keys) return `change ${i}: ${keys}`;
  if (!isPlain(c.ref) || !Object.hasOwn(REF_KEYS, c.ref.type)) return `change ${i}: unknown ref type ${JSON.stringify(c.ref?.type)}`;
  const ref = keysProblem(c.ref, REF_KEYS[c.ref.type]);
  if (ref) return `change ${i}: ref ${ref}`;
  if (!Object.values(c.ref).every(isText)) return `change ${i}: ref names are non-empty strings`;
  if (!plainOrNull(c.from) || !plainOrNull(c.to)) return `change ${i}: from and to are objects or null`;
  return null;
}

function itemProblem(stored) {
  const keys = keysProblem(stored, ITEM_KEYS);
  if (keys) return keys;
  if (!ID.item.test(stored.id)) return `id ${JSON.stringify(stored.id)} is not h<n>`;
  if (!Number.isFinite(stored.at)) return 'at is not a time';
  if (!ITEM_SOURCES.includes(stored.source)) return `unknown source ${JSON.stringify(stored.source)}`;
  if (stored.source === 'controller' ? !isText(stored.hat) : stored.hat !== null) return 'hat is the controller\'s Position, else null';
  if (!isPlain(stored.cause)) return 'cause is not an object';
  if (!Array.isArray(stored.changes)) return 'changes is not a list';
  for (const [i, c] of stored.changes.entries()) {
    const p = changeProblem(c, i);
    if (p) return p;
  }
  return null;
}

/** @param {string[]} facilityIds the directory's */
function viewsProblem(views, facilityIds, world) {
  if (!isPlain(views)) return 'views is not an object';
  for (const [fac, table] of Object.entries(views)) {
    if (!facilityIds.includes(fac)) return `views name the Facility ${fac}, which no facility file names`;
    if (!isPlain(table)) return `views.${fac} is not an object`;
    for (const [id, marks] of Object.entries(table)) {
      if (!Object.hasOwn(world.flights, id)) return `views.${fac} names ${id}, which is not a flight the file holds`;
      const p = storedMarksProblem(marks);
      if (p) return `views.${fac}.${id}: ${p}`;
    }
  }
  return null;
}

/** @param {{ flights, places }} world the records already read */
function undoFloorsProblem(floors, world) {
  if (!isPlain(floors)) return 'undoFloors is not an object';
  for (const [id, n] of Object.entries(floors)) {
    if (!Object.hasOwn(world.flights, id) && !Object.hasOwn(world.places, id)) return `undoFloors names ${id}, which the file does not hold`;
    if (!Number.isInteger(n) || n < 1) return `undoFloors.${id} must be an integer >= 1`;
  }
  return null;
}

function outboxEntryProblem(entry) {
  if (!isPlain(entry)) return 'not an object';
  return ID.outbox.test(entry.id) ? null : `id ${JSON.stringify(entry.id)} is not o<n>`;
}

const LINK_KEYS = Object.freeze(['flightId', 'noted', 'acked', 'rerouted', 'consumed']);

function planLinkProblem(link) {
  const keys = keysProblem(link, LINK_KEYS);
  if (keys) return keys;
  if (link.flightId !== null && !ID.flight.test(link.flightId)) return 'flightId is a flight id or null';
  if (!plainOrNull(link.noted) || !plainOrNull(link.acked)) return 'noted and acked are objects or null';
  if (typeof link.rerouted !== 'boolean' || typeof link.consumed !== 'boolean') return 'rerouted and consumed are booleans';
  return null;
}

module.exports = { ID, keysProblem, relationProblem, requestProblem, itemProblem, viewsProblem, undoFloorsProblem,
  outboxEntryProblem, planLinkProblem, LINK_KEYS };
