'use strict';

// Which items flight-world.json keeps, and which of them count toward a subject's undo (questions.md Q34;
// STATE-MODEL-PLAN-S2 Task 9, S7; mid-review R2 M5). The audit is flight-history.jsonl (history-log.js), which keeps
// every item. Each subject has its own window:
//   - a place, or an ACTIVE flight: its last KEEP_PER_SUBJECT items;
//   - an ENDED flight: the item that ended it (the newest item whose life change ENDS it), kept explicitly, so the end
//     stays undoable (S7; Q42: "undo covers a slip" of PRK after landing) even when a later item touches the flight.
//     Ruling (lane B): Q34 says "the items of ACTIVE subjects"; read literally, a dropped flight could never be undone.
// An item is kept whole when any subject's window holds it, but it counts toward a subject's undo only while that
// subject's own window holds it (R2 M5): an item kept through another subject must not surface to the undo pick once
// a newer item of the subject was dropped. The floor of a subject is the counter number of the newest item that has
// left its window; every older item touching it has left too, the floor only rises, and it is persisted
// (`undoFloors`), so a window that widens again (the undo of an end) does not take back what it dropped.
// An item's subjects are its cause's `subjectId`, every change's `subjectId`, and the subject (or flight parties) of
// every request or relation it changed.

const { numberOf } = require('./ids.js');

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

/** Whether `item` ends flight `id` (its life goes to ENDED). */
const ends = (item, id) => item.changes.some(c => c.ref.type === 'life' && c.ref.subjectId === id && c.to?.state === 'ENDED');

/** Per subject the indexes (into `items`, oldest first) of the items touching it, newest first. */
function touchingOf(items) {
  const out = new Map();
  for (let i = items.length - 1; i >= 0; i--) {
    for (const id of subjectsOf(items[i])) {
      if (!out.has(id)) out.set(id, []);
      out.get(id).push(i);
    }
  }
  return out;
}

/**
 * `id`'s window (see the head) out of `touching` (its items' indexes, newest first). A subject the world no longer
 * holds has none.
 * @returns {number[]} indexes into `items`
 */
function windowOf(items, world, id, touching) {
  if (Object.hasOwn(world.places, id)) return touching.slice(0, KEEP_PER_SUBJECT);
  if (!Object.hasOwn(world.flights, id)) return [];
  if (world.flights[id].life.state === 'ACTIVE') return touching.slice(0, KEEP_PER_SUBJECT);
  const end = touching.find(i => ends(items[i], id));
  return end === undefined ? [] : [end];
}

const held = (world, id) => Object.hasOwn(world.places, id) || Object.hasOwn(world.flights, id);

/**
 * @param {object[]} items oldest first
 * @param {object} world the world after the newest item
 * @param {{ [subjectId]: number }} floors the stored floors
 * @returns {{ items: object[], floors: object }} the kept items, oldest first (the same array when nothing is dropped),
 *          and the floors of the subjects the world holds
 */
function retain(items, world, floors) {
  const keep = new Array(items.length).fill(false);
  const next = {};
  const touchingAll = touchingOf(items);
  for (const id of new Set([...touchingAll.keys(), ...Object.keys(floors)])) {
    if (!held(world, id)) continue;
    const touching = touchingAll.get(id) ?? [];
    const win = new Set(windowOf(items, world, id, touching));
    let floor = floors[id] ?? 0;
    for (const i of touching) {
      if (win.has(i)) keep[i] = true;
      else floor = Math.max(floor, numberOf(items[i].id));
    }
    if (floor > 0) next[id] = floor;
  }
  return { items: keep.every(Boolean) ? items : items.filter((_, i) => keep[i]), floors: next };
}

/**
 * Which items count toward `subjectId`'s undo (R2 M5): an ENDED flight's ending item only, else the items above the
 * subject's floor (retain() has just kept every item of its window); none for a subject the world no longer holds (a
 * retired record, end review R3a I4).
 * @returns {(item) => boolean}
 */
function undoCounts(items, world, floors, subjectId) {
  if (!held(world, subjectId)) return () => false;   // a record that left the world (retire.js): NOT_UNDOABLE
  const fl = Object.hasOwn(world.flights, subjectId) ? world.flights[subjectId] : null;
  if (fl && fl.life.state !== 'ACTIVE') {
    const touching = touchingOf(items).get(subjectId) ?? [];
    const ids = new Set(windowOf(items, world, subjectId, touching).map(i => items[i].id));
    return (item) => ids.has(item.id);
  }
  const floor = floors[subjectId] ?? 0;
  return (item) => numberOf(item.id) > floor;
}

module.exports = { KEEP_PER_SUBJECT, subjectsOf, ends, retain, undoCounts };
