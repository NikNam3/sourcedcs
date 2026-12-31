'use strict';

// Deck traffic (docs/adr/0239): who may use which piece of the deck, for all tows at once. Pure.
//   groundOf(tows)   [{ side, jet, alongM }] -> { side: { untilM, for, isRing } } so far along its way each may roll now, and the side it waits for there (null: nobody, `untilM` Infinity); `isRing`: that one waits for it too, one of them needs another way
// A tow that began later waits for every one that began earlier where their ways come too near to each other, tug and all, until that one is past; only who stands in the other's way already, after
// he got another one, goes first. So whoever is waited for does not wait for one that waits for him, and all get through. Pilots, people and elevators are not looked at here (flight-runtime/ships/deck/rolling.js): nobody can tell a pilot to wait.

const G = require('../geometry.js'), W = require('../way.js'), { isNearer } = require('../outline.js'), { barOf } = require('../respot/bar.js'), { tugOf, toJet, toTug } = require('../respot/road.js');

const STEP_M = 2, JETS_M = 0.9, TUGS_M = 0.5, FAR_M = 34, NEAR_M = 24; // between two that roll: outline to outline, and from a tug to either
const AT_M = 2; // it stands there
const BEFORE_M = 3; // so far before the first metre that is not his he stands

const shapes = new WeakMap(); // way -> where the jet and its tug are every two metres of it
function shapesOf(way, type) {
  if (!shapes.has(way)) {
    const long = W.lengthOf(way), legs = barOf(type, way), n = Math.ceil(long / STEP_M), out = [], points = [];
    let m = 0;
    for (const leg of legs) leg.forEach((p, i) => { if (i) m += G.gap(leg[i - 1], p); points.push({ m, ...p }); });
    for (let i = 0, k = 0; i <= n; i += 1) {
      const at = Math.min(long, i * STEP_M);
      while (k < points.length - 1 && points[k + 1].m <= at) k += 1;
      const p = { ...W.along(way, at), type, deg: points[k].deg, th: points[k].th };
      out.push({ p, tug: tugOf(p) });
    }
    shapes.set(way, out);
  }
  return shapes.get(way);
}

function isMet(a, b) {
  const m = G.gap(a.p, b.p);
  return m < FAR_M && ((m < NEAR_M && isNearer(a.p, b.p, JETS_M)) || toJet(b.p, a.tug) < TUGS_M || toJet(a.p, b.tug) < TUGS_M || toTug(a.tug, b.tug) < TUGS_M);
}

const meetings = new WeakMap(); // way -> other way -> for each step of the first the last step of the other at which they are too near, -1: never
function meetingsOf(mine, type, its, other) {
  if (!meetings.has(mine)) meetings.set(mine, new WeakMap());
  const all = meetings.get(mine);
  if (!all.has(its)) {
    const a = shapesOf(mine, type), b = shapesOf(its, other);
    all.set(its, a.map((x) => { for (let j = b.length - 1; j >= 0; j -= 1) if (isMet(x, b[j])) return j; return -1; }));
  }
  return all.get(its);
}

const isEarlier = (a, b) => a.jet.since < b.jet.since || (a.jet.since === b.jet.since && a.side < b.side);
const stepOf = ({ alongM }) => Math.floor(alongM / STEP_M);
/** The first step of `mine` still to come that is too near to where `its` is now; -1: none. */
function standsOn(mine, its) {
  const a = shapesOf(W.wayOf(mine.jet), mine.jet.type), b = shapesOf(W.wayOf(its.jet), its.jet.type), there = b[Math.min(b.length - 1, stepOf(its))];
  for (let n = Math.ceil(mine.alongM / STEP_M) + 1; n < a.length; n += 1) if (isMet(a[n], there)) return n;
  return -1;
}

/** All tows in one row, the first one first: as they began, but whoever stands in the way of one comes before him, and before all that one goes before. One row for all: nobody waits in a circle. */
function inRow(tows) {
  const row = [], open = new Set();
  const add = (mine) => {
    if (row.includes(mine) || open.has(mine)) return;
    open.add(mine);
    for (const its of tows) if (its !== mine && standsOn(mine, its) >= 0) add(its);
    row.push(mine);
  };
  [...tows].sort((a, b) => (isEarlier(a, b) ? -1 : 1)).forEach(add);
  return row;
}

/** @param {{ side, jet, alongM }[]} tows */
function groundOf(tows) {
  const row = inRow(tows);
  const may = Object.fromEntries(row.map((mine, n) => {
    const way = W.wayOf(mine.jet), from = Math.ceil(mine.alongM / STEP_M);
    let untilM = Infinity, waitsFor = null;
    const until = (k, its) => { const m = Math.max(0, k * STEP_M - BEFORE_M); if (k >= 0 && m < untilM) { untilM = m; waitsFor = its.side; } };
    row.forEach((its, k) => {
      if (k === n) return;
      if (k > n) { until(standsOn(mine, its), its); return; } // both stand in the other's way: seen when one of them gets another way
      const last = meetingsOf(way, mine.jet.type, W.wayOf(its.jet), its.jet.type), at = stepOf(its);
      until(last.findIndex((m, x) => x > from && m >= at && m >= 0), its);
    });
    return [mine.side, { untilM, for: waitsFor, isAt: untilM <= mine.alongM + AT_M }];
  }));
  for (const side of Object.keys(may)) { // two in each other's way, or more in a ring: waiting helps none of them
    let x = side;
    for (let n = 0; n < row.length && x && may[x].isAt; n += 1) { x = may[x].for; if (x === side) { may[side].isRing = true; break; } }
  }
  return may;
}

module.exports = { groundOf };
