'use strict';

// A session view as a snapshot body, and the difference of two views as a delta body (STATE-MODEL-PLAN-S2 Task 12;
// docs/wip/DES-STATE-MODEL.md §5.7 "sent as diffs", H197). Views are session-view.js's.
//   snapshot  { hats, records, relations, requests, places, shipAircraft, ways } as lists in id order, `views`, `sections`, `options` as
//             maps, `items` oldest first
//   delta     records, relations, requests, places, shipAircraft, ways: `{ updated: [whole object], removed: [id] }` (a subject that became
//             shown comes whole; one that went is in `removed`); views `{ [facilityId]: { [flightId]: marks | null } }`
//             and sections `{ [flightId]: { [hat]: Section | null } | null }` name only what changed (null: gone);
//             options is diffOptions (Task 6) of the two views' option maps; items as session-view.js deltaItems
// An object is compared by its JSON (made once per view), so equal content is never resent.

const { diffOptions } = require('../../flight/options-diff.js');
const { compareIds } = require('../../flight/requests.js');

const TABLES = Object.freeze(['records', 'relations', 'requests', 'places', 'shipAircraft', 'ways']);
const MAPS = Object.freeze(['views', 'sections']);

const objects = (table) => [...table.values()].map(e => e.obj);
const keysOf = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort(compareIds);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** @returns {object} the snapshot body of `view` with `items` */
function snapshotBody(view, items) {
  const out = { hats: [...view.hats] };
  for (const t of TABLES) out[t] = objects(view[t]);
  return { ...out, views: view.views, sections: view.sections, options: view.options, items };
}

/** `{ updated, removed }` of two id tables. */
function diffTable(prev, next) {
  const updated = [];
  for (const [id, e] of next) if (prev.get(id)?.json !== e.json) updated.push(e.obj);
  const removed = [...prev.keys()].filter(id => !next.has(id));
  return { updated, removed };
}

/** Two-level map diff: `{ [k]: { [k2]: value | null } | null }`, only what changed. */
function diffNested(prev, next) {
  const out = {};
  for (const k of keysOf(prev, next)) {
    if (!Object.hasOwn(next, k)) { out[k] = null; continue; }
    const a = prev[k] ?? {};
    const b = next[k];
    const inner = {};
    for (const k2 of keysOf(a, b)) if (!same(a[k2], b[k2])) inner[k2] = Object.hasOwn(b, k2) ? b[k2] : null;
    if (Object.keys(inner).length) out[k] = inner;
  }
  return out;
}

/** @returns {object} the delta body from `prev` to `next` with `items` */
function deltaBody(prev, next, items) {
  const out = {};
  for (const t of TABLES) out[t] = diffTable(prev[t], next[t]);
  for (const m of MAPS) out[m] = diffNested(prev[m], next[m]);
  return { ...out, options: diffOptions(prev.options, next.options), items };
}

/** @returns {boolean} the delta body carries nothing */
function isEmptyBody(body) {
  return TABLES.every(t => body[t].updated.length === 0 && body[t].removed.length === 0)
    && [...MAPS, 'options'].every(m => Object.keys(body[m]).length === 0) && body.items.length === 0;
}

module.exports = { snapshotBody, deltaBody, isEmptyBody };
