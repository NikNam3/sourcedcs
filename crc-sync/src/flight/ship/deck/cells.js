'use strict';

// A flight deck in cells of two metres, and what stands near each: what is asked of thousands of points, and is the same for all of a cell, is worked out once (docs/adr/0235). Pure but for that memory.
//   cellsOf(plan)           { count, of(p) the number of its cell, -1 beyond the deck, middleOf(cell), next [[cell steps, metres], …] to the eight round it }
//   isOnDeck(plan, p)       to a quarter of a metre
//   isInner(plan, cell)     so far from every edge that all wheels are on the deck there, whatever the heading
//   wallsNear(plan, cell, m)  points of the island's outline nearer than that to somewhere in the cell
//   nearOf(others, plan, cell, reachOf)   the numbers in `others` of those nearer than reachOf(o) to somewhere in the cell; `others` is one array as long as nothing changes
//   createHeap()            numbers, each with a rank: the lowest rank first

const G = require('./geometry.js');

const CELL_M = 2, HALF_M = 1.45;  // from the middle of a cell to its corner
const FINE = 4;                   // cells of isOnDeck in a metre
const BEYOND_M = 20;
const WHEELS_M = 5.8;             // from the middle of a jet

const plans = new WeakMap();
function cellsOf(plan) {
  if (!plans.has(plan)) {
    const fs = plan.hull.map(([f]) => f), rs = plan.hull.map(([, r]) => r), f0 = Math.floor((Math.min(...fs) - BEYOND_M) / CELL_M), r0 = Math.floor((Math.min(...rs) - BEYOND_M) / CELL_M);
    const rows = Math.ceil((Math.max(...fs) + BEYOND_M) / CELL_M) - f0 + 1, wide = Math.ceil((Math.max(...rs) + BEYOND_M) / CELL_M) - r0 + 1, count = rows * wide;
    const at = (i, j) => (i < 0 || j < 0 || i >= rows || j >= wide ? -1 : i * wide + j);
    plans.set(plan, {
      count, wide, at, f0, r0, fine: new Uint8Array(count * (CELL_M * FINE) ** 2), inner: new Uint8Array(count), walls: new Map(), wallPoints: wallsOf(plan),
      of: (p) => at(Math.round(p.f / CELL_M) - f0, Math.round(p.r / CELL_M) - r0),
      middleOf: (cell) => ({ f: (Math.floor(cell / wide) + f0) * CELL_M, r: (cell % wide + r0) * CELL_M }),
      next: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => [x * wide + y, CELL_M * Math.hypot(x, y)]),
    });
  }
  return plans.get(plan);
}

/** The island's outline as points. */
const wallsOf = ({ island }) => island.flatMap(([f, r], i) => { const [x, y] = island[(i + 1) % island.length], n = Math.ceil(Math.hypot(x - f, y - r) / 2); return Array.from({ length: n }, (_, k) => ({ f: f + (x - f) * k / n, r: r + (y - r) * k / n })); });

const NO = 1, YES = 2; // 0: not asked yet
function isOnDeck(plan, { f, r }) {
  const { fine, wide, count, f0, r0 } = cellsOf(plan), i = Math.round(f * FINE), j = Math.round(r * FINE), long = wide * CELL_M * FINE, x = i - f0 * CELL_M * FINE, y = j - r0 * CELL_M * FINE;
  if (x < 0 || y < 0 || y >= long || x * long >= count * (CELL_M * FINE) ** 2) return false;
  const key = x * long + y;
  if (fine[key] === 0) fine[key] = [-0.125, 0.125].every(a => [-0.125, 0.125].every(b => G.isOnDeck(plan, { f: i / FINE + a, r: j / FINE + b }))) ? YES : NO;
  return fine[key] === YES;
}

function isInner(plan, cell) {
  const { inner, middleOf } = cellsOf(plan);
  if (inner[cell] === 0) {
    const p = middleOf(cell), least = WHEELS_M + HALF_M + 0.3;
    inner[cell] = G.isOnDeck(plan, p) && G.toEdge(plan.hull, p) > least && G.toEdge(plan.island, p) > least ? YES : NO;
  }
  return inner[cell] === YES;
}

function wallsNear(plan, cell, m) {
  const { walls, wallPoints, middleOf } = cellsOf(plan), key = cell * 64 + Math.ceil(m);
  if (!walls.has(key)) { const p = middleOf(cell); walls.set(key, wallPoints.filter(w => G.gap(w, p) < Math.ceil(m) + HALF_M)); }
  return walls.get(key);
}

const nears = new WeakMap(); // others -> cell -> [number]
function nearOf(others, plan, cell, reachOf) {
  if (!nears.has(others)) nears.set(others, new Map());
  const all = nears.get(others);
  if (!all.has(cell)) { const p = cellsOf(plan).middleOf(cell); all.set(cell, others.flatMap((o, i) => (G.gap(o, p) < reachOf(o) + HALF_M ? [i] : []))); }
  return all.get(cell);
}

function createHeap() {
  const items = [], ranks = [];
  return {
    get size() { return items.length; },
    push(rank, item) {
      let i = items.length;
      for (; i > 0; i = (i - 1) >> 1) { const up = (i - 1) >> 1; if (ranks[up] <= rank) break; items[i] = items[up]; ranks[i] = ranks[up]; }
      items[i] = item;
      ranks[i] = rank;
    },
    pop() {
      const top = items[0], last = items.pop(), rank = ranks.pop(), n = items.length;
      if (!n) return top;
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= n) break;
        if (k + 1 < n && ranks[k + 1] < ranks[k]) k += 1;
        if (ranks[k] >= rank) break;
        items[i] = items[k];
        ranks[i] = ranks[k];
        i = k;
      }
      items[i] = last;
      ranks[i] = rank;
      return top;
    },
  };
}

module.exports = { CELL_M, cellsOf, isOnDeck, isInner, wallsNear, nearOf, createHeap };
