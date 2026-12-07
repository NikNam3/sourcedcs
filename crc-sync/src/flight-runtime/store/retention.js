'use strict';

// Which items flight-world.json keeps (questions.md Q34; STATE-MODEL-PLAN-S2 Task 9): only what undo (S7) and the
// snapshot read. The audit is flight-history.jsonl (history-log.js), which keeps every item.
//   - a place, or an ACTIVE flight: its last KEEP_PER_SUBJECT items;
//   - an ENDED flight: its newest item only, the one that ended it, so the end stays undoable (S7; Q42: "undo covers a
//     slip" of PRK after landing). Ruling (lane B): Q34 says "the items of ACTIVE subjects"; read literally, a dropped
//     flight could never be undone.
// An item is kept whole when any subject it touches keeps it. Its subjects are its cause's `subjectId`, every change's
// `subjectId`, and the subject (or flight parties) of every request or relation it changed.

const KEEP_PER_SUBJECT = 50;

const isText = (x) => typeof x === 'string' && x.length > 0;

/** The subject ids `item` touches. */
function subjectsOf(item) {
  const out = new Set();
  if (isText(item.cause.subjectId)) out.add(item.cause.subjectId);
  for (const c of item.changes) {
    if (isText(c.ref.subjectId)) out.add(c.ref.subjectId);
    for (const v of [c.from, c.to]) {
      if (!v || typeof v !== 'object') continue;
      if (c.ref.type === 'request' && isText(v.subjectId)) out.add(v.subjectId);
      if (c.ref.type === 'relation' && Array.isArray(v.parties)) {
        for (const p of v.parties) for (const id of [p.flightId, p.placeId]) if (isText(id)) out.add(id);
      }
    }
  }
  return out;
}

/** How many items a subject keeps: 0 for a subject the world no longer holds. */
function quotaOf(world, id) {
  if (Object.hasOwn(world.places, id)) return KEEP_PER_SUBJECT;
  if (!Object.hasOwn(world.flights, id)) return 0;
  return world.flights[id].life.state === 'ACTIVE' ? KEEP_PER_SUBJECT : 1;
}

/**
 * @param {object[]} items oldest first
 * @param {object} world
 * @returns {object[]} the kept items, oldest first (the same array when nothing is dropped)
 */
function retain(items, world) {
  const left = new Map();
  const keep = new Array(items.length).fill(false);
  for (let i = items.length - 1; i >= 0; i--) {
    for (const id of subjectsOf(items[i])) {
      if (!left.has(id)) left.set(id, quotaOf(world, id));
      if (left.get(id) > 0) { keep[i] = true; left.set(id, left.get(id) - 1); }
    }
  }
  return keep.every(Boolean) ? items : items.filter((_, i) => keep[i]);
}

module.exports = { KEEP_PER_SUBJECT, subjectsOf, retain };
