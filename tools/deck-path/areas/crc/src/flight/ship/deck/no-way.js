'use strict';

// What is remembered of the ways that were not found, so that nothing is searched for twice (docs/adr/0233, 0235). Pure but for that memory.
//   findOnce(q, shut)            W.findWay(q), or null at once while it is known that there are none: those that were in the way still stand there, whoever else came or went; a way found before is given again while it is open.
//                                q as way.js has it, `shut` what q.isShut is made of. One that only met another tow is asked for again, and `q.met.times` counts it
//                                One the search gave up is not proven: it holds until some of all that stood there have left, or one, where nothing rolls
//   isKnownShut(q, shut)         whether that is known
//   whoIsIn(q, shut, without, catapults)   null: not known to have no way. Else [{ side, unit } or { catapult }] without which alone there would be one, found one by one with each call; where
//                                no catapult alone is enough, all of them; where nobody alone is, those round it. `catapults` those in use, `without(some)` is q.isShut as if those launched nobody
// What is measured of a pilot's aircraft that stands is not the same each time: it counts as moved from a metre on.

const G = require('./geometry.js');
const W = require('./way.js');

const ASKED = 4;
const KEPT = 6, MOST = 2000, MOST_ASKED = 200;
const MOVED_M = 1, TURNED_DEG = 5;
const ROUND_M = 22;
const LEFT = 4; // so many jets have to leave while others roll before one is searched for again that was given up

/** A Map of the last few of each key, the newest first, that loses the oldest key: the same is asked with this one gone, then with that one. */
function forgetful() {
  const all = new Map();
  return { of: k => all.get(k) ?? [], add: (k, v) => { const last = all.get(k) ?? []; all.delete(k); if (all.size >= MOST) all.delete(all.keys().next().value); all.set(k, [v, ...last].slice(0, KEPT)); } };
}
const found = forgetful(); // from, to and what is shut, as text -> { way, texts, units } the search found among those
const failed = forgetful(); // the same from, to and what is shut, as text -> { by: [text], units: [pilots' aircraft] } that were in the way
const asked = new Map();  // the same with all that stands there -> { units, by, left }

const isPilot = (o) => o.unit !== undefined && o.unit !== null;
const isSame = (a, b) => a.type === b.type && G.gap(a, b) < MOVED_M && Math.abs(((a.h - b.h) % 360 + 540) % 360 - 180) < TURNED_DEG;
const isAmong = (u, units) => units.some(b => b.unit === u.unit && isSame(b, u));

const told = new WeakMap(); // others, one array for all questions about one jet -> { texts, units }
function toldOf(others) {
  if (!told.has(others)) told.set(others, { texts: new Set(others.filter(o => !isPilot(o)).map(o => JSON.stringify(o))), units: others.filter(isPilot) });
  return told.get(others);
}

const numbers = new WeakMap(); // the drawings asked about, of ships and of hangars: what holds in one says nothing about another
let drawings = 0;
function numberOf(plan) {
  if (!numbers.has(plan)) numbers.set(plan, drawings += 1);
  return numbers.get(plan);
}
const textOf = (q, shut) => JSON.stringify([numberOf(q.plan), q.from, q.to, q.type, q.isQuick === true, shut]);
/** Why there is none, known from before, or null. What was not found in full is not found quickly either. */
function whyNot(q, shut) {
  const { texts, units } = toldOf(q.others), most = q.towed?.length ? LEFT : 0; // nothing rolls: it is worth another search as soon as one has left
  const isSure = (last) => !last.all || last.all.filter(t => !texts.has(t)).length <= most;
  const stands = (last) => last.by.every(t => texts.has(t)) && last.units.every(u => isAmong(u, units)) && isSure(last);
  return failed.of(textOf({ ...q, isQuick: false }, shut)).find(stands) ?? (q.isQuick ? failed.of(textOf(q, shut)).find(stands) : null) ?? null;
}

const reasonOf = (by) => ({ by: [...by].filter(o => !isPilot(o)).map(o => JSON.stringify(o)), units: [...by].filter(isPilot) });

const isKnownShut = (q, shut) => whyNot(q, shut) !== null;

function findOnce(q, shut) {
  if (whyNot(q, shut)) return null;
  const before = foundBefore(q, shut);
  if (before && !W.isMeeting(before, q.towed ?? [], q.waitsAt?.(before))) return before;
  const quick = { ...q, isQuick: true }, by = new Set(), known = whyNot(quick, shut), { legs, isMet } = known ? { legs: null, isMet: false } : W.plainWay({ ...q, by });
  if (isMet && q.met) q.met.times += 1;
  if (legs) keep(q, shut, legs);
  if (legs || isMet) return legs;
  if (!known) failed.add(textOf(quick, shut), reasonOf(by));
  return q.isQuick ? null : searchOnce(q, shut, known ?? reasonOf(by));
}

const wayKey = (q, shut) => textOf({ ...q, isQuick: false }, shut);
const keep = (q, shut, way) => found.add(wayKey(q, shut), { way, ...toldOf(q.others) });
/** A way found before that is still open: nobody stands there who did not then, or nobody on it. */
function foundBefore(q, shut) {
  const { texts, units } = toldOf(q.others);
  return found.of(wayKey(q, shut)).find(last => ([...texts].every(t => last.texts.has(t)) && units.every(u => isAmong(u, last.units))) || W.isOpen(q, last.way))?.way ?? null;
}

/** A way the search found is kept: it often waits for a tow that passes. */
function searchOnce(q, shut, plain) {
  const key = wayKey(q, shut), by = new Set(), before = foundBefore(q, shut), asked = { ...q, by }, way = before ?? W.fullWay(asked);
  if (!way) {
    const why = reasonOf(by);
    failed.add(key, { by: [...plain.by, ...why.by], units: [...plain.units, ...why.units], ...(asked.isUnsure && { all: [...toldOf(q.others).texts] }) });
    return null;
  }
  if (!before) keep(q, shut, way);
  const isMet = W.isMeeting(way, q.towed, q.waitsAt?.(way));
  if (isMet && q.met) q.met.times += 1;
  return isMet ? null : way;
}

/** The nearest ones, any of which may be in the way, and the catapults in use. */
function askedOf(q, catapults) {
  const nearest = (p) => [...q.others].sort((a, b) => G.gap(a, p) - G.gap(b, p)).slice(0, ASKED);
  return [...catapults.map(no => ({ catapults: [no] })), ...(catapults.length > 1 ? [{ catapults }] : []),
    ...new Set([...nearest(q.from), ...nearest(q.to)])];
}

/** Those round one that is shut in, or round where it is to go; else the nearest of those on the way between. */
function roundIt(q, why) {
  const wasIn = q.others.filter(o => (isPilot(o) ? isAmong(o, why.units) : why.by.includes(JSON.stringify(o))));
  const between = [...wasIn].sort((a, b) => G.gap(a, q.from) - G.gap(b, q.from)).slice(0, ASKED);
  return ([q.from, q.to].map(p => wasIn.filter(o => G.gap(o, p) < ROUND_M)).find(some => some.length) ?? between).map(({ side, unit }) => ({ side, unit }));
}

function lastOf(q, shut) {
  const { texts, units } = toldOf(q.others), key = `${textOf(q, shut)} ${[...texts]}`, last = asked.get(key);
  if (last && last.units.length === units.length && units.every(u => isAmong(u, last.units))) return last;
  if (asked.size >= MOST_ASKED) asked.clear();
  asked.set(key, { units, by: [], left: null });
  return asked.get(key);
}

function whoIsIn(q, shut, without, catapults) {
  const why = whyNot({ ...q, isQuick: false }, shut);
  if (!why) return null;
  const last = lastOf(q, shut);
  last.left ??= askedOf(q, catapults);
  const next = last.left.shift(); // would the plain curves find a way without it? One each time
  if (!next) return last.by.length ? last.by : roundIt(q, why);
  if (next.catapults) {
    if (next.catapults.length > 1 && last.by.length) return last.by;
    if (W.findWay({ ...q, isQuick: true, isShut: without(next.catapults) })) last.by.push(...next.catapults.map(catapult => ({ catapult })));
  } else if (W.findWay({ ...q, isQuick: true, others: q.others.filter(o => o.side !== next.side || o.unit !== next.unit) })) last.by.push({ side: next.side, unit: next.unit });
  return last.by;
}

module.exports = { findOnce, isKnownShut, whoIsIn };
