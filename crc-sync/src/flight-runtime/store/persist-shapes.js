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
//              controller's item (else null), a cause of one of the six shapes (causeProblem; mid-review R2 M7),
//              changes `{ ref, from, to }` whose ref is one of world.js's five types with exactly its keys, from/to an
//              object or null. persist.js checks the items are in ascending id order (pickUndo and retention read
//              them oldest first).
//   views      views.js's marks, on a Facility of the directory and a flight the file holds
//   undoFloors `{ [subjectId]: n }` (retention.js): a flight or place the file holds, n an integer >= 1
//   outbox     `{ id: 'o<n>', planId, status, at }` (P6; plans/status-outbox.js): planId the SOT plan id as text (a
//              positive integer), status one of OUTBOX_STATUSES (the four the SOT takes from crc-sync, Task 4), at wall ms
//   planLinks  `{ [planId]: { flightId, noted, acked, rerouted, consumed } }` (questions.md Q39): flightId a flight id
//              or null, noted/acked an object or null (ADR 0175 I2's version, Task 11's), rerouted/consumed booleans

const { RELATIONS } = require('../../flight/relations/index.js');
const { partiesProblem } = require('../../flight/relation-kit.js');
const { KEYS: REQUEST_KEYS, STATES: REQUEST_STATES, openRequest } = require('../../flight/requests.js');
const { storedMarksProblem } = require('./views.js');
const { recordOf } = require('../../flight/engine/world.js');

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x.length > 0;
const isVersion = (x) => Number.isInteger(x) && x >= 0;
const plainOrNull = (x) => x === null || isPlain(x);
const ID = Object.freeze({ flight: /^f[1-9][0-9]*$/, shipAircraft: /^sa[1-9][0-9]*$/, relation: /^rel[1-9][0-9]*$/, request: /^r[1-9][0-9]*$/,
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
  const gone = stored.parties.find(p => p.flightId !== undefined && !Object.hasOwn(world.flights, p.flightId));
  if (gone) return `a party names ${gone.flightId}, which the file does not hold`;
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
  if (!recordOf(world, stored.subjectId)) {
    return `subject ${stored.subjectId} is not a record the file holds`;
  }
  if (stored.relation && !Object.hasOwn(world.relations, stored.relation.id)) return `relation ${stored.relation.id} is not in the file`;
  return null;
}

/** Why a ship aircraft does not fit the world just read (its ship, its flight), or null. */
function shipAircraftProblem({ ship, flightId }, world, shipIds) {
  if (!shipIds.includes(ship)) return `ship ${ship} is not in any facility file`;
  return flightId === null || Object.hasOwn(world.flights, flightId) ? null : `flight ${flightId} is not in the file`;
}

const ITEM_KEYS = Object.freeze(['id', 'at', 'source', 'hat', 'cause', 'changes']);
const ITEM_SOURCES = Object.freeze(['controller', 'world', 'pilot']);
const REF_KEYS = Object.freeze({ fact: ['type', 'subjectId', 'fact'], life: ['type', 'subjectId'], relation: ['type', 'id'],
  request: ['type', 'id'], record: ['type', 'subjectId'], link: ['type', 'subjectId'], callsign: ['type', 'subjectId'] });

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

const isId = (re, x) => typeof x === 'string' && re.test(x);

/** Why a line's cause does not name its subject and its actions (H290), or null. */
function lineProblem({ subjectId, line }, itemId) {
  if (!isText(subjectId)) return 'subjectId is a non-empty string';
  if (!Array.isArray(line) || line.length < 2) return 'line is two actions or more';
  for (const [i, c] of line.entries()) {
    if (!isPlain(c) || c.subjectId !== subjectId || (c.fact === undefined && c.relation === undefined && !['link', 'end', 'rename'].includes(c.kind))) {
      return `line[${i}]: an action names its subject and its fact or relation`;
    }
    const p = causeProblem(c, itemId);
    if (p) return `line[${i}]: ${p}`;
  }
  return null;
}

/**
 * Why `cause` is none of the engine's six shapes (apply.js, create.js, end.js, undo.js, line/index.js), or null:
 *   input    `{ subjectId, fact | relation, kind }`, an answer's with `answer` and `request` too
 *   create   `{ subjectId, kind: 'create' }`, a ship aircraft's `kind: 'link'` and `'rename'` too
 *   end      `{ subjectId, kind: 'end', reason }`
 *   line     `{ subjectId, line: [input cause, …] }`, two actions or more
 *   undo     `{ undo }`: an item older than this one
 *   trigger  `{ kind: 'trigger' }` (recheck)
 */
function causeProblem(cause, itemId) {
  if (!isPlain(cause)) return 'not an object';
  if (Object.hasOwn(cause, 'undo')) {
    const keys = keysProblem(cause, ['undo']);
    if (keys) return keys;
    if (!isId(ID.item, cause.undo)) return `undo ${JSON.stringify(cause.undo)} is not h<n>`;
    return Number(cause.undo.slice(1)) < Number(itemId.slice(1)) ? null : `undo ${cause.undo} is not older than the item`;
  }
  if (!Object.hasOwn(cause, 'subjectId')) return keysProblem(cause, ['kind']) ?? (cause.kind === 'trigger' ? null : 'a cause without a subject is a trigger');
  if (Object.hasOwn(cause, 'line')) return keysProblem(cause, ['subjectId', 'line']) ?? lineProblem(cause, itemId);
  if (!isText(cause.subjectId) || !isText(cause.kind)) return 'subjectId and kind are non-empty strings';
  const on = ['fact', 'relation'].filter(k => Object.hasOwn(cause, k));
  if (on.length === 0) {
    if (['create', 'link', 'rename'].includes(cause.kind)) return keysProblem(cause, ['subjectId', 'kind']);
    if (cause.kind === 'end') return keysProblem(cause, ['subjectId', 'kind', 'reason']) ?? (isText(cause.reason) ? null : 'reason is a non-empty string');
    return `an input's cause names its fact or relation (kind ${cause.kind})`;
  }
  if (on.length === 2) return 'a cause names a fact or a relation, not both';
  const answer = Object.hasOwn(cause, 'answer') || Object.hasOwn(cause, 'request') ? ['answer', 'request'] : [];
  const keys = keysProblem(cause, ['subjectId', on[0], 'kind', ...answer]);
  if (keys) return keys;
  if (!isText(cause[on[0]])) return `${on[0]} is a non-empty string`;
  if (answer.length && (!isText(cause.answer) || !isId(ID.request, cause.request))) return 'an answer names its answer and request r<n>';
  return null;
}

function itemProblem(stored) {
  const keys = keysProblem(stored, ITEM_KEYS);
  if (keys) return keys;
  if (!ID.item.test(stored.id)) return `id ${JSON.stringify(stored.id)} is not h<n>`;
  if (!Number.isFinite(stored.at)) return 'at is not a time';
  if (!ITEM_SOURCES.includes(stored.source)) return `unknown source ${JSON.stringify(stored.source)}`;
  if (stored.source === 'controller' ? !isText(stored.hat) : stored.hat !== null) return 'hat is the controller\'s Position, else null';
  const cause = causeProblem(stored.cause, stored.id);
  if (cause) return `cause: ${cause}`;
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
    if (!recordOf(world, id)) return `undoFloors names ${id}, which the file does not hold`;
    if (!Number.isInteger(n) || n < 1) return `undoFloors.${id} must be an integer >= 1`;
  }
  return null;
}

/** The statuses crc-sync sends the SOT (sot/src/domains/flight-plans/status.ts SENT_STATUSES). */
const OUTBOX_STATUSES = Object.freeze(['active', 'closed', 'cancelled', 'purged']);
const OUTBOX_KEYS = Object.freeze(['id', 'planId', 'status', 'at']);

function outboxEntryProblem(entry) {
  const keys = keysProblem(entry, OUTBOX_KEYS);
  if (keys) return keys;
  if (!ID.outbox.test(entry.id)) return `id ${JSON.stringify(entry.id)} is not o<n>`;
  if (!(typeof entry.planId === 'string' && /^[1-9][0-9]*$/.test(entry.planId))) return 'planId is a SOT plan id (a positive integer as text)';
  if (!OUTBOX_STATUSES.includes(entry.status)) return `status ${JSON.stringify(entry.status)} is not one of ${OUTBOX_STATUSES.join(' ')}`;
  return Number.isFinite(entry.at) && entry.at >= 0 ? null : 'at is wall ms';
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

module.exports = { ID, keysProblem, relationProblem, requestProblem, shipAircraftProblem, itemProblem, viewsProblem, undoFloorsProblem,
  outboxEntryProblem, planLinkProblem, LINK_KEYS, OUTBOX_STATUSES };
