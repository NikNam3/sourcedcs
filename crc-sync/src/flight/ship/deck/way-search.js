'use strict';

// A way for a jet on a tow bar where the plain curves of way.js find none: a hybrid A* over the deck (docs/adr/0229). Pure.
//   search(q)   q as way.js has it -> [{ p: { f, r, h }, way: 1 pulled, -1 pushed, 0 the start }, …], it ends less than a cell from q.to; or null
//   reachFrom(q)   to => whether one gets from q.from to there at all, roughly
//   straighten(leg, isPushed, isRoom)   the same leg without the bends the cells gave it
// Places are cells of a metre and 15 degrees, one step a short arc.

const G = require('./geometry.js');
const { roomFor, isPointFree, turn } = require('./way-room.js');

const TURN_M = 7;                     // the tightest curve of its middle
const TURN_DEG = 15;
const STEP_M = TURN_M * TURN_DEG * Math.PI / 180;
const COST = Object.freeze({ pushed: 1.5, change: 9, curve: 0.12, steer: 0.4 });
const NEAR = Object.freeze({ m: 1.1, deg: 7.9 }); // it has arrived
const HASTE = 1.6;                    // more than 1: not always the shortest, found sooner
const MOST = 12_000;                  // places looked at, then there is no way
const CELL_M = 2;                     // of the rough map that says how far it still is
const PASSES = 250;                   // of pulling a leg straight
const TIGHTEST = 1.4 * TURN_DEG / STEP_M; // degrees a metre on the way to it

const rad = (deg) => deg * Math.PI / 180;

/** A queue that gives the cheapest first. */
function createHeap() {
  const items = [];
  const swap = (i, j) => { [items[i], items[j]] = [items[j], items[i]]; };
  return {
    get size() { return items.length; },
    push(item) {
      let i = items.push(item) - 1;
      while (i > 0 && items[(i - 1) >> 1].rank > items[i].rank) { swap(i, (i - 1) >> 1); i = (i - 1) >> 1; }
    },
    pop() {
      const top = items[0], last = items.pop();
      if (!items.length) return top;
      items[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, least = [i, l, l + 1].filter(k => k < items.length).reduce((a, b) => (items[b].rank < items[a].rank ? b : a));
        if (least === i) return top;
        swap(i, least);
        i = least;
      }
    },
  };
}

/** How far it is to `to` for a point, round what stands there: a function of a place, Infinity where none gets there. */
function farFrom(q, isFree = isPointFree(q), priceOf = () => 1) {
  const keyOf = (i, j) => i * 1000 + j, cellOf = (p) => [Math.round(p.f / CELL_M), Math.round(p.r / CELL_M)];
  const far = new Map(), open = createHeap(), [a, b] = cellOf(q.to);
  open.push({ rank: 0, i: a, j: b });
  while (open.size) {
    const { rank, i, j } = open.pop();
    if (far.has(keyOf(i, j))) continue;
    far.set(keyOf(i, j), rank);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      if (!far.has(keyOf(i + x, j + y)) && isFree({ f: (i + x) * CELL_M, r: (j + y) * CELL_M })) open.push({ rank: rank + CELL_M * Math.hypot(x, y) * priceOf({ f: (i + x) * CELL_M, r: (j + y) * CELL_M }), i: i + x, j: j + y });
    }
  }
  return (p) => { // between the four round it, else it goes in zigzags
    const i = Math.floor(p.f / CELL_M), j = Math.floor(p.r / CELL_M), x = p.f / CELL_M - i, y = p.r / CELL_M - j;
    const of4 = [[i, j, (1 - x) * (1 - y)], [i + 1, j, x * (1 - y)], [i, j + 1, (1 - x) * y], [i + 1, j + 1, x * y]].map(([a, b, part]) => [far.get(keyOf(a, b)), part]).filter(([v]) => v !== undefined);
    const parts = of4.reduce((sum, [, part]) => sum + part, 0);
    return parts > 0 ? of4.reduce((sum, [v, part]) => sum + v * part, 0) / parts : Infinity;
  };
}

const ARCS = [1, -1].flatMap(way => [0, 1, -1].map(steer => ({ way, steer })));
function moved(p, { way, steer }, stepM) {
  const by = way * steer * TURN_DEG, middle = rad(p.h + by / 2);
  return { f: p.f + way * stepM * Math.cos(middle), r: p.r + way * stepM * Math.sin(middle), h: p.h + by };
}

/** The steps from `from` to within a cell of `to`: [{ p, way }], or null. `isClear`: asked of each step too, [[from, to]]. For one that taxis (way-out.js) its own room,
 *  curves and nearness, what a metre costs where, and forwards only. */
function search(q, isClear = () => true, { isRoom = roomFor(q), isFree, turnM = TURN_M, isForward = false, near = NEAR, priceOf = () => 1 } = {}) {
  const { from, to } = q, far = farFrom(q, isFree, priceOf), stepM = turnM * TURN_DEG * Math.PI / 180, arcs = isForward ? ARCS.filter(a => a.way > 0) : ARCS, open = createHeap(), done = new Set(), best = new Map();
  const keyOf = (p, way) => (((Math.round(p.f) + 500) * 1000 + Math.round(p.r) + 500) * 24 + ((Math.round(p.h / TURN_DEG) % 24) + 24) % 24) * 3 + way + 1;
  const left = (p) => far(p) + Math.abs(turn(p.h, to.h)) / TURN_DEG * 0.3;
  open.push({ rank: 0, cost: 0, p: from, way: 0, steer: 0, before: null });
  while (open.size && done.size < MOST) {
    const at = open.pop(), key = keyOf(at.p, at.way);
    if (done.has(key)) continue;
    done.add(key);
    if (G.gap(at.p, to) < near.m && Math.abs(turn(at.p.h, to.h)) <= near.deg) {
      const steps = [];
      for (let n = at; n; n = n.before) steps.unshift({ p: n.p, way: n.way });
      return steps;
    }
    for (const arc of arcs) {
      const p = moved(at.p, arc, stepM);
      const next = keyOf(p, arc.way);
      if (done.has(next) || !isRoom(p) || !isClear([[at.p, p]])) continue;
      const cost = at.cost + stepM * priceOf(p) * (arc.way < 0 ? COST.pushed : 1) * (1 + COST.curve * Math.abs(arc.steer)) + (at.way !== 0 && at.way !== arc.way ? COST.change : 0) + COST.steer * Math.abs(arc.steer - at.steer);
      const rank = cost + HASTE * left(p);
      if (rank === Infinity || (best.get(next) ?? Infinity) <= rank) continue;
      best.set(next, rank);
      open.push({ rank, cost, p, way: arc.way, steer: arc.steer, before: at });
    }
  }
  return null;
}

/** The leg pulled straight like a string, as far as there is room and no curve gets too tight; its two ends stay as they are. */
function straighten(leg, isPushed, isRoom) {
  const at = leg.map(p => ({ ...p })), last = at.length - 1;
  const facing = (a, b, near) => { const h = Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI + (isPushed ? 180 : 0); return near + turn(near, h); };
  const bend = (a, p, b) => Math.abs(turn(facing(a, p, p.h), facing(p, b, p.h))) / Math.max(0.5, (G.gap(a, p) + G.gap(p, b)) / 2);
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (let i = 2; i < last - 1; i += 1) {
      const [a, p, b] = [at[i - 1], at[i], at[i + 1]], to = { f: p.f + (a.f + b.f - 2 * p.f) * 0.45, r: p.r + (a.r + b.r - 2 * p.r) * 0.45 };
      const next = { ...to, h: facing(a, b, p.h) };
      const bends = (q) => Math.max(bend(at[i - 2], a, q), bend(a, q, b), bend(q, b, at[i + 2]));
      if (bends(next) <= Math.max(TIGHTEST, bends(p)) && isRoom(next)) at[i] = next;
    }
  }
  return at;
}

/** Whether there is any way out of where it stands to a place, roughly and quickly: one flood of the deck for as many places as are asked for. */
function reachFrom(q) {
  let far = null;
  const near = [-8, -4, 0, 4, 8].flatMap(f => [-8, -4, 0, 4, 8].map(r => ({ f, r }))).filter(({ f, r }) => Math.hypot(f, r) < 9);
  return (to) => { far ??= farFrom({ ...q, to: q.from }); return near.some(d => far({ f: to.f + d.f, r: to.r + d.r }) < Infinity); };
}

module.exports = { reachFrom, TURN_M, search, straighten };
