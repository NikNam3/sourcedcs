'use strict';

// What is remembered of the ways that were not found, so that nothing is searched for twice and the answer stands while nothing has changed (docs/adr/0233). Pure but for that memory.
//   findOnce(q, shut)            W.findWay(q), or null at once when it found none for just this. q as way.js has it, `shut` what q.isShut is made of
//   keyOf(q, shut)               the question as text, the pilots' aircraft to the nearest 2 m
//   whoIsIn(q, shut, without, catapults)   null: not known to have no way. Else [{ side, unit } or { catapult }] without which alone there would be one, found one by one with each call; where
//                                no catapult alone is enough, all of them. `catapults` those in use, `without(some)` is q.isShut as if those launched nobody
// What is measured of a pilot's aircraft that stands is not the same each time: it counts as moved from a metre on.

const G = require('./geometry.js');
const W = require('./way.js');

const ASKED = 4;
const MOST = 200;
const MOVED_M = 1, TURNED_DEG = 5;

const known = new Map(); // a question without the pilots' aircraft, as text -> { units, by, left }

const isPilot = (o) => o.unit !== undefined && o.unit !== null;
const textOf = (q, shut) => JSON.stringify([q.from, q.to, q.type, q.isQuick, q.others.filter(o => !isPilot(o)), q.towed.length, shut]);
const keyOf = (q, shut) => `${textOf(q, shut)} ${q.others.filter(isPilot).map(u => [u.unit, Math.round(u.f / 2), Math.round(u.r / 2)])}`;
const isSame = (a, b) => a.type === b.type && G.gap(a, b) < MOVED_M && Math.abs(((a.h - b.h) % 360 + 540) % 360 - 180) < TURNED_DEG;
const areSame = (before, units) => before.length === units.length && units.every(u => before.some(b => b.unit === u.unit && isSame(b, u)));

function lastOf(q, shut) {
  const last = known.get(textOf(q, shut));
  return last && areSame(last.units, q.others.filter(isPilot)) ? last : null;
}

/** The nearest ones, any of which may be in the way, and the catapults in use. */
function askedOf(q, catapults) {
  const nearest = (p) => [...q.others].sort((a, b) => G.gap(a, p) - G.gap(b, p)).slice(0, ASKED);
  return [...catapults.map(no => ({ catapults: [no] })), ...(catapults.length > 1 ? [{ catapults }] : []),
    ...new Set([...nearest(q.from), ...nearest(q.to)])];
}

function findOnce(q, shut) {
  if (lastOf(q, shut)) return null;
  const way = W.findWay(q);
  if (known.size > MOST) known.clear();
  if (!way && !q.towed.length) known.set(textOf(q, shut), { units: q.others.filter(isPilot), by: [], left: null });
  return way;
}

function whoIsIn(q, shut, without, catapults) {
  const last = lastOf({ ...q, isQuick: false }, shut);
  if (!last) return null;
  last.left ??= askedOf(q, catapults);
  const next = last.left.shift(); // would the plain curves find a way without it? That may take a tenth of a second or two: one each time
  if (!next) return last.by;
  if (next.catapults) {
    if (next.catapults.length > 1 && last.by.length) return last.by;
    if (W.findWay({ ...q, isQuick: true, isShut: without(next.catapults) })) last.by.push(...next.catapults.map(catapult => ({ catapult })));
  } else if (W.findWay({ ...q, isQuick: true, others: q.others.filter(o => o.side !== next.side || o.unit !== next.unit) })) last.by.push({ side: next.side, unit: next.unit });
  return last.by;
}

module.exports = { findOnce, keyOf, whoIsIn };
