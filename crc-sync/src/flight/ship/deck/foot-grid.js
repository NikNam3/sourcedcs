'use strict';

// The grid tugs and people find their ways on (docs/adr/0237; foot-way.js, tow-track.js). Pure.
//   CELL_M, N, N_F, N_R, STEPS · at(i)  the middle of a cell
//   edgesOf(plan)   metres from each cell to the deck's edge or the island, 0 off it · edgeAt(plan, p)
//   eachNear(p, reach, visit)   the cells round a point · joined(blocked, start)   2 for each cell that can be reached
//   openFor(deck, need, edge)   the cells blocked by the edge and by what stands on deck, for one who needs so much room

const G = require('./geometry.js');
const { awayFrom, standingOn } = require('./crew-near.js');

const CELL_M = 1.25, FROM = Object.freeze({ f: -164, r: -40 }), N_F = 272, N_R = 66, N = N_F * N_R, REACH_M = 14;
const STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

const at = (i) => ({ f: FROM.f + Math.floor(i / N_R) * CELL_M, r: FROM.r + (i % N_R) * CELL_M });
const cellOf = ({ f, r }) => [Math.round((f - FROM.f) / CELL_M), Math.round((r - FROM.r) / CELL_M)];

const EDGES = new WeakMap(); // plan -> metres from each cell to the deck's edge, 0 off it
function edgesOf(plan) {
  if (!EDGES.has(plan)) EDGES.set(plan, Float32Array.from({ length: N }, (_, i) => { const p = at(i); return G.isOnDeck(plan, p) ? Math.min(G.toEdge(plan.hull, p), G.toEdge(plan.island, p)) : 0; }));
  return EDGES.get(plan);
}

function eachNear(p, reach, visit) {
  const [a, b] = cellOf(p), n = Math.ceil(reach / CELL_M);
  for (let x = Math.max(0, a - n); x <= Math.min(N_F - 1, a + n); x += 1) for (let y = Math.max(0, b - n); y <= Math.min(N_R - 1, b + n); y += 1) visit(x * N_R + y);
}

const edgeAt = (plan, p) => (G.isOnDeck(plan, p) ? Math.min(G.toEdge(plan.hull, p), G.toEdge(plan.island, p)) : 0);

function joined(blocked, start) {
  const seen = Uint8Array.from(blocked), stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const i = stack.pop(), a = Math.floor(i / N_R), b = i % N_R;
    for (const [da, db] of STEPS) { const x = a + da, y = b + db, j = x * N_R + y; if (x >= 0 && y >= 0 && x < N_F && y < N_R && !seen[j]) { seen[j] = 2; stack.push(j); } }
  }
  seen[start] = 2;
  return seen;
}

function openFor(deck, need, edge, more = []) {
  const blocked = Uint8Array.from(edgesOf(deck.plan), m => (m < edge ? 1 : 0));
  for (const o of [...standingOn(deck), ...more]) eachNear(o, o.unit ? REACH_M + 4 : REACH_M, (i) => { if (!blocked[i] && awayFrom(o, at(i)) < need) blocked[i] = 1; });
  return blocked;
}

module.exports = { CELL_M, N, N_F, N_R, STEPS, at, cellOf, edgesOf, edgeAt, eachNear, joined, openFor };
