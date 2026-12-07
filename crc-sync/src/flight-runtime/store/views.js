'use strict';

// The per-Facility view marks of a flight (docs/wip/DES-STATE-MODEL.md §5.1 "a Facility can also dismiss its view",
// §6.1; STATE-MODEL-PLAN-S2 Task 9, S5; questions.md Q27): `views[facilityId][flightId] = { order?, colour?, remarks?,
// dismissed? }`. Marks are no facts: the store writes them without a history item, as it writes bindings (S5).
//   order     a number, the Facility's own sort position for the flight (local)
//   colour    a non-empty string, the Facility's colour mark (local)
//   remarks   a string, the Facility's own note (local; a record's shared remarks are a fact's, not this)
//   dismissed true: the Facility no longer works the flight (DES §5.1). Its party Positions do not count in Task 10's
//             no-party check and Task 12's session view (Q27; partiesOf stays party by the facts)
// A mark set to null (or dismissed set to false) is removed; a flight with no mark left leaves the table.
// Q27's two rules: the control holder's Facility may not dismiss (DES: "a flight it no longer works"; the holder ends
// it instead: BAD_ARGS "you hold control: end it"); and a Facility's dismissal is cleared when an item gives one of its
// Positions a party reason it did not have before (a new request, an offer: the flight is its work again).

const { refuse } = require('../../flight/refusal.js');

const MARK_KEYS = Object.freeze(['order', 'colour', 'remarks', 'dismissed']);
const CHECKS = Object.freeze({
  order: (v) => Number.isFinite(v),
  colour: (v) => typeof v === 'string' && v.length > 0,
  remarks: (v) => typeof v === 'string',
  dismissed: (v) => typeof v === 'boolean',
});
const RULE = Object.freeze({ order: 'a number', colour: 'a non-empty string', remarks: 'a string', dismissed: 'a boolean' });
const HOLDING = Object.freeze(['HELD', 'TRANSFER_AGREED']);

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Why `marks` is not a marks change (null removes a mark), or null. */
function marksProblem(marks) {
  if (!isPlain(marks)) return 'marks is not an object';
  for (const [k, v] of Object.entries(marks)) {
    if (!MARK_KEYS.includes(k)) return `unknown mark ${k}`;
    if (v !== null && !CHECKS[k](v)) return `${k} is ${RULE[k]} or null`;
  }
  return null;
}

/** Why a stored mark entry is wrong (no nulls on disk, dismissed only true), or null. */
function storedMarksProblem(marks) {
  const p = marksProblem(marks);
  if (p) return p;
  if (Object.keys(marks).length === 0) return 'an empty mark entry';
  if (Object.values(marks).includes(null)) return 'a null mark';
  return marks.dismissed === false ? 'dismissed is stored only as true' : null;
}

/** The Position holding control of `flight`, or null. */
function holderOf(flight) {
  const control = flight.facts.control;
  return HOLDING.includes(control.state) ? control.values.holder : null;
}

/** BAD_ARGS when `facilityId` would dismiss a flight one of its Positions holds control of (Q27), else null. */
function dismissProblem(flight, facilityId, marks, facilityOf) {
  if (marks.dismissed !== true) return null;
  const holder = holderOf(flight);
  return holder !== null && facilityOf(holder) === facilityId ? refuse('BAD_ARGS', { detail: 'you hold control: end it' }) : null;
}

/** `views` with `marks` applied to the entry of (facilityId, flightId); the same object when nothing changes. */
function withMarks(views, facilityId, flightId, marks) {
  const table = views[facilityId] ?? {};
  const entry = { ...(table[flightId] ?? {}) };
  for (const [k, v] of Object.entries(marks)) {
    if (v === null || (k === 'dismissed' && v === false)) delete entry[k];
    else entry[k] = v;
  }
  if (JSON.stringify(entry) === JSON.stringify(table[flightId] ?? {})) return views;
  const nextTable = { ...table };
  if (Object.keys(entry).length) nextTable[flightId] = entry;
  else delete nextTable[flightId];
  const out = { ...views };
  if (Object.keys(nextTable).length) out[facilityId] = nextTable;
  else delete out[facilityId];
  return out;
}

/** Every (facilityId, flightId) whose entry holds `dismissed`. */
function dismissals(views) {
  return Object.entries(views).flatMap(([fac, table]) => Object.keys(table).filter(id => table[id].dismissed === true)
    .map(id => ({ facilityId: fac, flightId: id })));
}

/**
 * Q27: the dismissals an item cleared, because it gave a Position of that Facility a party reason (visibility.js
 * partyLinks: a fact, a request, a relation, the plan) it did not have before.
 * @param {object} views
 * @param {Set<string>} touched the flights the item touched
 * @param {(flightId) => { positionId, reason }[]} before the flight's party links before the item
 * @param {(flightId) => { positionId, reason }[]} after the flight's party links after it
 * @param {(positionId) => string|null} facilityOf
 * @returns {{ views, cleared: { facilityId, flightId }[] }}
 */
function undismissNewParties(views, touched, before, after, facilityOf) {
  let out = views;
  const cleared = [];
  for (const d of dismissals(views)) {
    if (!touched.has(d.flightId)) continue;
    const key = (l) => `${l.positionId} ${l.reason}`;
    const had = new Set(before(d.flightId).map(key));
    if (!after(d.flightId).some(l => !had.has(key(l)) && facilityOf(l.positionId) === d.facilityId)) continue;
    out = withMarks(out, d.facilityId, d.flightId, { dismissed: null });
    cleared.push(d);
  }
  return { views: out, cleared };
}

/** `views` without the entries of flights the world no longer holds (an undone create). */
function pruneViews(views, world) {
  let out = views;
  for (const [fac, table] of Object.entries(views)) {
    for (const id of Object.keys(table)) {
      if (!Object.hasOwn(world.flights, id)) out = withMarks(out, fac, id, Object.fromEntries(Object.keys(table[id]).map(k => [k, null])));
    }
  }
  return out;
}

module.exports = { MARK_KEYS, marksProblem, storedMarksProblem, dismissProblem, withMarks, undismissNewParties, pruneViews };
