'use strict';

// Where a way has to bend, cheaply: a straight line as wide as the jet and a metre more from its place to the other; where an aircraft stands on it there is a corner, moved out to the nearer side. Pure.
//   lineOf(q)   { corners: [{ f, r }], from the start to the goal }
// Turns are not thought of, nor which way the nose points: it only says beside whom the way goes, and where.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { fromOutline } = require('./outline.js');

const SPARE_M = 0.5, LOOK_M = 1, OUT_M = 70, AT_END_M = 12, DEPTH = 4; // to each side; along the line; moved out so far at most; not looked at so near an end; so often a piece is bent again

function lineOf({ plan, from, to, type, others }) {
  const half = TYPES[type].halfWidthM + SPARE_M;
  const isOnDeck = (p) => G.isOnDeck(plan, p) && Math.min(G.toEdge(plan.hull, p), G.toEdge(plan.island, p)) >= half;
  const inWay = (p) => others.find(o => Math.abs(o.f - p.f) < 11 + half && Math.abs(o.r - p.r) < 11 + half && fromOutline(o, p) < half);
  const isFree = (p) => isOnDeck(p) && !inWay(p), isEnd = (p) => G.gap(p, from) < AT_END_M || G.gap(p, to) < AT_END_M;
  const pointsOf = (a, b) => { const n = Math.ceil(G.gap(a, b) / LOOK_M); return Array.from({ length: Math.max(0, n - 1) }, (_, i) => ({ f: a.f + (b.f - a.f) * (i + 1) / n, r: a.r + (b.r - a.r) * (i + 1) / n })); };
  /** Moved out square to the line, to the nearer side with room. */
  function out(p, a, b) {
    const long = G.gap(a, b), u = -(b.r - a.r) / long, v = (b.f - a.f) / long;
    for (let m = LOOK_M; m <= OUT_M; m += LOOK_M) for (const s of [1, -1]) { const x = { f: p.f + u * m * s, r: p.r + v * m * s }; if (isFree(x)) return x; }
    return null;
  }
  /** The corners between two points. */
  function between(a, b, depth) {
    const hit = new Map(); // who stands on it -> where along it
    for (const p of pointsOf(a, b)) { if (isEnd(p)) continue; const o = isOnDeck(p) ? inWay(p) : 'EDGE'; if (o) { if (!hit.has(o)) hit.set(o, []); hit.get(o).push(p); } }
    if (!hit.size) return [];
    if (!depth) return []; // a hint only: what is left is for the curves
    const at = [...hit.values()].map(l => out(l[l.length >> 1], a, b)).filter(Boolean);
    const row = [a, ...at, b], all = [];
    for (let i = 1; i < row.length; i += 1) { const more = between(row[i - 1], row[i], depth - 1); all.push(...more, ...(i < row.length - 1 ? [row[i]] : [])); }
    return all;
  }
  const corners = between(from, to, DEPTH);
  // pulled tight: a corner that is not needed is left out
  const row = [from, ...corners, to], isClear = (a, b) => pointsOf(a, b).every(p => isEnd(p) || isFree(p)), tight = [from];
  for (let i = 0; i < row.length - 1;) { let k = row.length - 1; while (k > i + 1 && !isClear(row[i], row[k])) k -= 1; tight.push(row[k]); i = k; }
  return { corners: tight.map(({ f, r }) => ({ f, r })) };
}

module.exports = { lineOf };
