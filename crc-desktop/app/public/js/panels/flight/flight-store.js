'use strict';

// The flights this session is shown, as the server's frames say (STATE-MODEL-PLAN-S3 Task 5; docs/wip/DES-STATE-MODEL.md
// §5.7, H197: the client holds no model and no rule). The frames are crc-sync's src/flight-runtime/wire/frames.js:
//   flight-snapshot  everything the hats see; replaces all this module holds
//   flight-delta     records, relations, requests, places, shipAircraft, ways as `{ updated, removed }`; views, sections and options as
//                    nested maps naming only what changed, null for what went; the new history items
// The server numbers every change of its store and sends each one to every session (an empty delta when nothing of it is
// this session's), so a delta more than one ahead means one was missed. A tick's delta repeats the number.
// Nobody writes here but the three frames: a typed entry waits for the server's answer. A leaf: it imports nothing.

/** History items kept per strip: what crc-sync's snapshot carries (session-view.js ITEMS_PER_SUBJECT). */
const ITEMS_PER_SUBJECT = 50;

const TABLES = ['records', 'relations', 'requests', 'places', 'shipAircraft', 'ways'];
/** The tables whose things have a history of their own. */
const SUBJECT_TABLES = ['records', 'places', 'shipAircraft'];

let _position = null;   // { seq, epoch }
let _hats = [];
let _tables = emptyTables();
let _views = {};        // facilityId -> flightId -> marks
let _sections = {};     // flightId -> hat -> Section
let _options = {};      // subjectId -> hat -> Options
let _items = new Map(); // item id -> item, oldest first
let _history = new Map(); // strip or place id -> its items, oldest first (a redraw reads every strip's)

function emptyTables() { return Object.fromEntries(TABLES.map(t => [t, new Map()])); }
const mapOf = (list) => new Map(list.map(x => [x.id, x]));
const byId = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });

/** Forget everything (the connection's Positions or the mission are gone). */
export function clearFlights() {
  _position = null;
  _hats = [];
  _tables = emptyTables();
  _views = {}; _sections = {}; _options = {};
  _items = new Map();
  _history = new Map();
}

export function applyFlightSnapshot(msg) {
  _position = { seq: msg.flightSeq, epoch: msg.flightEpoch };
  _hats = [...msg.hats];
  _tables = Object.fromEntries(TABLES.map(t => [t, mapOf(msg[t])]));
  _views = msg.views; _sections = msg.sections; _options = msg.options;
  _items = mapOf(msg.items);
  trimItems();
}

/** `target` with the named keys replaced, null removing one, down to `depth` levels of maps. */
function patched(target, changes, depth) {
  const out = { ...target };
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) delete out[k];
    else out[k] = depth > 1 ? patched(out[k], v, depth - 1) : v;
  }
  return out;
}

/** The ids of the strips and places an item is about (crc-sync retention.js subjectsOf). */
function subjectsOf(item) {
  const out = new Set([item.cause?.subjectId]);
  for (const { ref, from, to } of item.changes) {
    out.add(ref.subjectId);
    for (const v of [from, to]) {
      if (ref.type === 'request') out.add(v?.subjectId);
      if (ref.type === 'relation') for (const p of v?.parties ?? []) { out.add(p.flightId); out.add(p.placeId); }
    }
  }
  return out;
}

/** Keeps each shown strip's and place's newest items, drops every other one. */
function trimItems() {
  const kept = new Set();
  _history = new Map();
  for (const item of [..._items.values()].sort(byId).reverse()) {
    for (const id of subjectsOf(item)) {
      if (!SUBJECT_TABLES.some(t => _tables[t].has(id))) continue;
      const own = _history.get(id) ?? [];
      if (own.length >= ITEMS_PER_SUBJECT) continue;
      _history.set(id, [item, ...own]);
      kept.add(item.id);
    }
  }
  _items = new Map([..._items].filter(([id]) => kept.has(id)));
}

/**
 * @returns {boolean} false when nothing was applied: no snapshot yet, another lifetime of the server's store, a change
 *   already held, or one after a gap. flight-ws.js decides whether to ask for a resync.
 */
export function applyFlightDelta(msg) {
  if (!_position || msg.flightEpoch !== _position.epoch) return false;
  if (msg.flightSeq < _position.seq || msg.flightSeq > _position.seq + 1) return false;
  _position = { seq: msg.flightSeq, epoch: msg.flightEpoch };
  for (const t of TABLES) {
    for (const x of msg[t].updated) _tables[t].set(x.id, x);
    for (const id of msg[t].removed) _tables[t].delete(id);
  }
  _views = patched(_views, msg.views, 2);
  _sections = patched(_sections, msg.sections, 2);
  _options = patched(_options, msg.options, 3);
  for (const item of msg.items) _items.set(item.id, item);
  trimItems();
  return true;
}

/** Where this client stands, or null before the first snapshot. */
export function flightPosition() { return _position && { ..._position }; }

/** The Positions the server sends flights for. */
export function flightHats() { return [..._hats]; }

export function flightRecords() { return [..._tables.records.values()].sort(byId); }
export function flightRecord(id) { return _tables.records.get(id) ?? null; }
/** What the lists on the map say of a flight, of one without a strip too (crc-sync flight-runtime/lists/list-rows.js). */
export function flightWays() { return [..._tables.ways.values()].sort(byId); }
/** The aircraft at this session's ships (crc-sync docs/adr/0220). */
export function shipAircraft() { return [..._tables.shipAircraft.values()].sort(byId); }
export function flightPlaces() { return [..._tables.places.values()]; }

/** The flight bound to this track, or whose coasting label it is (crc-sync docs/adr/0213), or null. */
export function flightByTrack(trackId) {
  if (trackId === null || trackId === undefined) return null;
  return flightRecords().find(r => r.bindings.track === trackId || r.coast?.contact === trackId) ?? null;
}

/** The requests waiting for an answer on this strip or place, oldest first. */
export function openRequestsFor(id) { return [..._tables.requests.values()].filter(r => r.subjectId === id).sort(byId); }

/** The relations this strip or place is a party of. */
export function relationsOf(id) {
  return [..._tables.relations.values()].filter(r => r.parties.some(p => p.flightId === id || p.placeId === id)).sort(byId);
}

/** Where this hat sees the strip: `{ section, group, sortKey, dimmed }`, or null when it does not. */
export function sectionAt(id, hat) { return _sections[id]?.[hat] ?? null; }

/** What this hat may write on it, per fact, with `requests` (crc-sync src/flight/options.js), or null. */
export function optionsAt(id, hat) { return _options[id]?.[hat] ?? null; }

/** The Facility's own marks on the strip (order, colour, remarks, dismissed), or null. */
export function viewMarksAt(facilityId, id) { return _views[facilityId]?.[id] ?? null; }

/** The strip's or place's history, oldest first. */
export function itemsOf(id) { return [...(_history.get(id) ?? [])]; }
