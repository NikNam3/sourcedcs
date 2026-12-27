'use strict';

// flight-world.json, the flight world on disk (STATE-MODEL-PLAN-S2 Task 9; DES §5.9; ADR 0095 strict start-up; Review
// Focus 1):
//   { v: 1, persistedWallAt, missionId, ids: { next }, records: [], relations: [], requests: [], items: [],
//     views: { [facilityId]: { [flightId]: marks } }, undoFloors: { [subjectId]: n }, outbox: [],
//     planLinks: { [planId]: link } }
// records: every flight, ship aircraft and place through record-io.js writeRecord (each fact with its module's persist `v`), flights
// in id order, then ship aircraft, then places; relations carry their module's `v`. items are only the kept ones (retention.js,
// questions.md Q34); the audit is flight-history.jsonl. undoFloors are retention.js's (mid-review R2 M5): per subject the
// counter number of the newest item that left its undo window. outbox (P6) and planLinks (Q39) are the plan loop's
// (Task 11).
// Strict read: bad JSON, an unknown or missing key, a newer `v` anywhere, a record readRecord refuses, a relation of an
// unknown kind, a request key requests.js does not know, an item ref of an unknown type, a place the facility files no
// longer name, an id at or above `ids.next` (a plan link's flight id included), items out of id order, an item cause
// of none of the five shapes (mid-review R2 M7): each throws FlightFileError(file, reason) and nothing is written (the
// store is never built). A missing file is a fresh world (answered null).

const fs = require('fs');
const { readRecord, writeRecord, readItem } = require('../../flight/record-io.js');
const { RELATIONS } = require('../../flight/relations/index.js');
const { compareIds } = require('../../flight/requests.js');
const { emptyWorld, recordOf } = require('../../flight/engine/world.js');
const { mergePlaces } = require('./places.js');
const { numberOf } = require('./ids.js');
const { writeAtomic } = require('./atomic-write.js');
const S = require('./persist-shapes.js');

const VERSION = 1;
const TOP_KEYS = Object.freeze(['v', 'persistedWallAt', 'missionId', 'ids', 'records', 'relations', 'requests', 'items', 'views',
  'undoFloors', 'outbox', 'planLinks']);

class FlightFileError extends Error {
  /** @param {string} file @param {string} reason */
  constructor(file, reason) {
    super(`[flight] ${file}: ${reason}`);
    this.name = 'FlightFileError';
    this.file = file;
    this.reason = reason;
  }
}

/** Each entry of `list` through `problem`, the first reason prefixed with `<what>[i]`. */
function eachOf(what, list, problem) {
  if (!Array.isArray(list)) return `${what} is not a list`;
  for (const [i, entry] of list.entries()) {
    const p = problem(entry, i);
    if (p) return `${what}[${i}]${typeof entry?.id === 'string' ? ` ${entry.id}` : ''}: ${p}`;
  }
  return null;
}

/** Records, relations and requests into a world, or the reason they cannot be. */
function readWorldParts(json, directory) {
  const world = emptyWorld();
  const stored = {};
  const records = eachOf('records', json.records, (raw) => {
    const rec = readRecord(raw);
    if (rec.error) return rec.error;
    if (recordOf(world, rec.id) || Object.hasOwn(stored, rec.id)) return 'a record id given twice';
    if (rec.kind === 'flight' && !S.ID.flight.test(rec.id)) return 'a flight id is f<n>';
    if (rec.kind === 'shipAircraft' && !S.ID.shipAircraft.test(rec.id)) return 'a ship aircraft id is sa<n>';
    if (rec.kind === 'place') stored[rec.id] = rec;
    else world[rec.kind === 'flight' ? 'flights' : 'shipAircraft'][rec.id] = rec;
    return null;
  });
  if (records) return records;
  const aircraft = eachOf('ship aircraft', Object.values(world.shipAircraft), (a) => S.shipAircraftProblem(a, world, directory.shipIds()));
  if (aircraft) return aircraft;
  const places = mergePlaces(stored, directory);
  if (places.error) return places.error;
  world.places = places;
  const twice = (table, id) => (Object.hasOwn(table, id) ? 'an id given twice' : null);
  const relations = eachOf('relations', json.relations, (r) => {
    const p = S.relationProblem(r, world) ?? twice(world.relations, r.id);
    if (!p) { const { v, ...rel } = r; world.relations[r.id] = rel; }
    return p;
  });
  if (relations) return relations;
  const requests = eachOf('requests', json.requests, (r) => {
    const p = S.requestProblem(r, world) ?? twice(world.requests, r.id);
    if (!p) world.requests[r.id] = r;
    return p;
  });
  return requests ?? world;
}

/** Items oldest first: ascending ids (R2 M7; undo-pick.js and retention.js read them in that order). */
function orderProblem(items) {
  const i = items.findIndex((it, k) => k > 0 && numberOf(it.id) <= numberOf(items[k - 1].id));
  return i < 0 ? null : `items[${i}] ${items[i].id}: not after ${items[i - 1].id} (items are oldest first)`;
}

/** Every counter id the file holds is below `next` (S4: an id is never given out twice). */
function idsProblem(next, world, items, outbox, undoFloors, planLinks) {
  const ids = [...Object.keys(world.flights), ...Object.keys(world.shipAircraft), ...Object.keys(world.relations), ...Object.keys(world.requests),
    ...items.map(i => i.id), ...outbox.map(o => o.id), ...Object.values(planLinks).map(l => l.flightId).filter(id => id !== null)];
  const high = ids.find(id => numberOf(id) >= next);
  if (high) return `${high} is at or above ids.next ${next}`;
  const floor = Object.entries(undoFloors).find(([, n]) => n >= next);
  return floor ? `undoFloors.${floor[0]} ${floor[1]} is at or above ids.next ${next}` : null;
}

function readTop(json, directory) {
  const keys = S.keysProblem(json, TOP_KEYS);
  if (keys) return keys;
  if (!Number.isInteger(json.v) || json.v < 1) return `v must be an integer >= 1, not ${JSON.stringify(json.v)}`;
  if (json.v > VERSION) return `version ${json.v} is newer than this crc-sync's ${VERSION}`;
  if (!Number.isFinite(json.persistedWallAt)) return 'persistedWallAt is not a time';
  if (json.missionId !== null && !(typeof json.missionId === 'string' && json.missionId)) return 'missionId is text or null';
  const idKeys = S.keysProblem(json.ids, ['next']);
  if (idKeys || !Number.isInteger(json.ids.next) || json.ids.next < 1) return `ids: ${idKeys ?? 'next must be an integer >= 1'}`;
  const world = readWorldParts(json, directory);
  if (typeof world === 'string') return world;
  const items = eachOf('items', json.items, S.itemProblem) ?? orderProblem(json.items);
  if (items) return items;
  const views = S.viewsProblem(json.views, directory.facilityIds(), world);
  if (views) return views;
  const floors = S.undoFloorsProblem(json.undoFloors, world);
  if (floors) return floors;
  const outbox = eachOf('outbox', json.outbox, S.outboxEntryProblem);
  if (outbox) return outbox;
  if (json.planLinks === null || typeof json.planLinks !== 'object' || Array.isArray(json.planLinks)) return 'planLinks is not an object';
  for (const [planId, link] of Object.entries(json.planLinks)) {
    const p = S.planLinkProblem(link);
    if (p) return `planLinks.${planId}: ${p}`;
  }
  const ids = idsProblem(json.ids.next, world, json.items, json.outbox, json.undoFloors, json.planLinks);
  if (ids) return ids;
  return { missionId: json.missionId, next: json.ids.next, world, items: json.items.map(it => readItem(it)), views: json.views,
    undoFloors: json.undoFloors, outbox: json.outbox, planLinks: json.planLinks };
}

/**
 * @param {string} file
 * @param {object} directory the facility directory (places, Facility ids)
 * @returns {null | { missionId, next, world, items, views, undoFloors, outbox, planLinks }} null when there is no file
 * @throws {FlightFileError} naming the file and the reason
 */
function readWorldFile(file, directory) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new FlightFileError(file, `unreadable: ${e.message}`);
  }
  let json;
  try { json = JSON.parse(text); } catch (e) { throw new FlightFileError(file, `not JSON: ${e.message}`); }
  const out = readTop(json, directory);
  if (typeof out === 'string') throw new FlightFileError(file, out);
  return out;
}

const byId = (a, b) => compareIds(a.id, b.id);
const byText = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The file's content but `v` and `persistedWallAt`, as JSON text (what "unchanged" compares). */
function bodyOf({ missionId, next, world, items, views, undoFloors, outbox, planLinks }) {
  const relation = (r) => ({ v: RELATIONS[r.kind].persist.version, ...r });
  return JSON.stringify({
    missionId, ids: { next },
    records: [...Object.values(world.flights).sort(byId), ...Object.values(world.shipAircraft).sort(byId), ...Object.values(world.places).sort(byText)].map(r => writeRecord(r)),
    relations: Object.values(world.relations).sort(byId).map(relation),
    requests: Object.values(world.requests).sort(byId),
    items, views, undoFloors: Object.fromEntries(Object.entries(undoFloors).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    outbox, planLinks,
  });
}

/** Write `body` (bodyOf's) atomically with the version and the wall time. */
function writeWorldFile(file, body, wallAt) {
  writeAtomic(file, `{"v":${VERSION},"persistedWallAt":${JSON.stringify(wallAt)},${body.slice(1)}\n`);
}

module.exports = { VERSION, FlightFileError, readWorldFile, bodyOf, writeWorldFile };
