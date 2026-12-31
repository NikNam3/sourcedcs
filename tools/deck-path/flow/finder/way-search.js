'use strict';

// A way for a jet on a tow bar where the plain curves of way.js find none: a hybrid A* over the deck (docs/adr/0229). Pure.
//   search(q)   q as way.js has it -> [{ p: { f, r, h }, way: 1 pulled, -1 pushed, 0 the start }, …], it ends less than a cell from q.to; or null; `q.isGivenUp`: there were more places to look at
//   reachFrom(q)   to => whether one gets from q.from to there at all, roughly
//   straighten(leg, isPushed, isRoom)   the same leg without the bends the cells gave it
// Places are cells of a metre and 15 degrees, one step a short arc.

const G = require('./geometry.js');
const C = require('./cells.js');
const { roomFor, isPointFree, turn } = require('./way-room.js');

const TURN_M = 7;                     // the tightest curve of its middle
const TURN_DEG = 15;
const STEP_M = TURN_M * TURN_DEG * Math.PI / 180;
const COST = Object.freeze({ pushed: 1.5, change: 9, curve: 0.12, steer: 0.4 });
const FLOOD = 2500;                   // as many places looked at take as long as one map of the deck
const NEAR = Object.freeze({ m: 1.1, deg: 7.9 }); // it has arrived
const HASTE = 1.6;                    // more than 1: not always the shortest, found sooner
const EVERY = Number(process.env.EV ?? 8);                      // of so many places one is asked whether a plain curve does the rest
const MOST = 12_000;                  // places looked at, then there is no way
const PASSES = 250, STILL_M = 0.005;  // of pulling a leg straight, until nothing moves so much any more
const TIGHTEST = 1.4 * TURN_DEG / STEP_M; // degrees a metre on the way to it

const rad = (deg) => deg * Math.PI / 180;

/** How far it is to `to` for a point, round what stands there: a function of a place, Infinity where none gets there. */
function farFrom(q, isFree = isPointFree(q), priceOf = null) {
  const { count, of, middleOf, next, wide, at, f0, r0 } = C.cellsOf(q.plan), far = new Float64Array(count).fill(Infinity), done = new Uint8Array(count), free = new Uint8Array(count), open = C.createHeap(), start = of(q.to);
  if (q.effort) q.effort.left -= FLOOD;
  if (start >= 0) { far[start] = 0; open.push(0, start); }
  while (open.size) {
    const cell = open.pop();
    if (done[cell]) continue;
    done[cell] = 1;
    for (const [by, metres] of next) {
      const to = cell + by;
      if (to < 0 || to >= count || done[to]) continue;
      free[to] ||= isFree(middleOf(to)) ? 1 : 2; // beyond the deck is not free: no step leads round its edge
      if (free[to] === 2) continue;
      const cost = far[cell] + metres * (priceOf ? priceOf(middleOf(to)) : 1);
      if (cost < far[to]) { far[to] = cost; open.push(cost, to); }
    }
  }
  return (p) => { // between the four round it, else it goes in zigzags
    const i = Math.floor(p.f / C.CELL_M), j = Math.floor(p.r / C.CELL_M), x = p.f / C.CELL_M - i, y = p.r / C.CELL_M - j, cell = at(i - f0, j - r0);
    if (cell < 0 || at(i + 1 - f0, j + 1 - r0) < 0) return Infinity;
    let sum = 0, parts = 0;
    const add = (v, part) => { if (v !== Infinity) { sum += v * part; parts += part; } };
    add(far[cell], (1 - x) * (1 - y));
    add(far[cell + wide], x * (1 - y));
    add(far[cell + 1], (1 - x) * y);
    add(far[cell + wide + 1], x * y);
    return parts > 0 ? sum / parts : Infinity;
  };
}

const ARCS = [1, -1].flatMap(way => [0, 1, -1].map(steer => ({ way, steer })));
function moved(p, { way, steer }, stepM) {
  const by = way * steer * TURN_DEG, middle = rad(p.h + by / 2);
  return { f: p.f + way * stepM * Math.cos(middle), r: p.r + way * stepM * Math.sin(middle), h: p.h + by };
}

/** The steps from `from` to within a cell of `to`: [{ p, way }], or null. `isClear`: asked of each step too, [[from, to]]. For one that taxis (way-out.js) its own room,
 *  curves and nearness, what a metre costs where, and forwards only. */
function search(q, isClear = () => true, { isRoom = roomFor(q), isFree, turnM = TURN_M, isForward = false, near = NEAR, priceOf = null, shot = null, isBackward = false, most = MOST } = {}) {
  const { from, to } = q, seen = new Set(), far = farFrom(q, isFree ?? isPointFree(q, seen), priceOf), stepM = turnM * TURN_DEG * Math.PI / 180, arcs = isForward ? ARCS.filter(a => a.way > 0) : ARCS, open = C.createHeap(), done = new Set(), best = new Map();
  const keyOf = (p, way) => (((Math.round(p.f) + 500) * 1000 + Math.round(p.r) + 500) * 24 + ((Math.round(p.h / TURN_DEG) % 24) + 24) % 24) * 3 + way + 1;
  const left = (p) => far(p) + Math.abs(turn(p.h, to.h)) / TURN_DEG * 0.3;
  if (far(from) === Infinity) { for (const o of seen) q.by?.add(o); return null; }
  open.push(0, { cost: 0, p: from, way: 0, steer: 0, before: null });
  // `shot(p, way, cost, stepsOf)`: asked now and then whether a plain curve does the rest; it says when that is enough. `isBackward`: from the goal, so ahead is pushed.
  const stepsTo = (at) => { const steps = []; for (let n = at; n; n = n.before) steps.unshift({ p: n.p, way: n.way }); return steps; };
  while (open.size && done.size < most) {
    const at = open.pop(), key = keyOf(at.p, at.way);
    if (done.has(key)) continue;
    done.add(key);
    if (shot && done.size % EVERY === 1 && shot(at.p, at.way, at.cost, () => stepsTo(at), done.size)) return null;
    if (G.gap(at.p, to) < near.m && Math.abs(turn(at.p.h, to.h)) <= near.deg) {
      const steps = [];
      for (let n = at; n; n = n.before) steps.unshift({ p: n.p, way: n.way });
      return steps;
    }
    for (const arc of arcs) {
      const p = moved(at.p, arc, stepM);
      const next = keyOf(p, arc.way);
      if (done.has(next) || !isRoom(p) || !isClear([[at.p, p]])) continue;
      const cost = at.cost + stepM * (priceOf ? priceOf(p) : 1) * ((arc.way < 0) !== isBackward ? COST.pushed : 1) * (1 + COST.curve * Math.abs(arc.steer)) + (at.way !== 0 && at.way !== arc.way ? COST.change : 0) + COST.steer * Math.abs(arc.steer - at.steer);
      const rank = cost + HASTE * left(p);
      if (rank === Infinity || (best.get(next) ?? Infinity) <= rank) continue;
      best.set(next, rank);
      open.push(rank, { cost, p, way: arc.way, steer: arc.steer, before: at });
    }
  }
  q.isGivenUp = open.size > 0;
  return null;
}

/** The leg pulled straight like a string, as far as there is room and no curve gets too tight; its two ends stay as they are. */
function straighten(leg, isPushed, isRoom) {
  const at = leg.map(p => ({ ...p })), last = at.length - 1;
  const facing = (a, b, near) => { const h = Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI + (isPushed ? 180 : 0); return near + turn(near, h); };
  const bend = (a, p, b) => Math.abs(turn(facing(a, p, p.h), facing(p, b, p.h))) / Math.max(0.5, (G.gap(a, p) + G.gap(p, b)) / 2);
  for (let pass = 0, most = Infinity; pass < PASSES && most > STILL_M; pass += 1) {
    most = 0;
    for (let i = 2; i < last - 1; i += 1) {
      const [a, p, b] = [at[i - 1], at[i], at[i + 1]], to = { f: p.f + (a.f + b.f - 2 * p.f) * 0.45, r: p.r + (a.r + b.r - 2 * p.r) * 0.45 };
      const next = { ...to, h: facing(a, b, p.h) };
      const bends = (q) => Math.max(bend(at[i - 2], a, q), bend(a, q, b), bend(q, b, at[i + 2]));
      if (bends(next) <= Math.max(TIGHTEST, bends(p)) && isRoom(next)) { most = Math.max(most, G.gap(next, p)); at[i] = next; }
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

module.exports = { reachFrom, TURN_M, TURN_DEG, ARCS, moved, farFrom, search, straighten };
