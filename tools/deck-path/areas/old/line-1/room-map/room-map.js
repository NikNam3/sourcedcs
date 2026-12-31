'use strict';

// How far it is to the nearest aircraft that stands there, from everywhere on the deck: worked out once for a place, then only looked up. Pure.
//   isWide(plan, others, p)        p { f, r, h, type } has more room to all of them than any rule asks for: no closer look is needed. false: look closely
//   farFrom(plan, others, p)       metres from a point to the nearest, at least that far, MOST_M at the most

const C = require('./cells.js');
const O = require('./outline.js');

const MOST_M = 12, HALF_CELL_M = 0.71; // farther is not told apart; from a cell's middle to its corner
const ROOM_M = 1.02;                   // so far apart a way is planned (way-room.js PLANNED_M)
const EVERY_M = 2.5;                   // a jet as circles on its length, so far apart
const PILOT_M = 1.4;                   // more beside one with a pilot

const maps = new WeakMap(); // others -> Float32Array by cell, NaN: not asked yet
function farFrom(plan, others, f, r) {
  const { count, of, middleOf } = C.cellsOf(plan), cell = of({ f, r }); if (cell < 0) return -1;
  let map = maps.get(others); if (!map || map.length !== count) { map = new Float32Array(count).fill(NaN); maps.set(others, map); }
  let m = map[cell];
  if (m !== m) { // eslint-disable-line no-self-compare -- NaN
    const p = middleOf(cell); m = MOST_M;
    for (const o of others) if (Math.abs(o.f - p.f) < 11 + m && Math.abs(o.r - p.r) < 11 + m) m = Math.min(m, O.isManned(o) ? O.spreadFrom(o, p) - PILOT_M : O.trueFrom(o, p, m));
    map[cell] = m;
  }
  return m - HALF_CELL_M;
}

const covers = new Map(); // type -> [ahead, reach, …]: circles that hold all of its outline
function coverOf(type) {
  if (!covers.has(type)) {
    const half = O.HALF[type] ?? O.HALF.F14, dots = half.flatMap(([x, y], i) => { const [u, v] = half[i + 1] ?? [x, 0]; return Array.from({ length: 41 }, (_, k) => [x + (u - x) * k / 40, y + (v - y) * k / 40]); }).concat([[half[0][0], 0]]), out = [];
    const last = Math.min(...dots.map(([x]) => x)), first = Math.max(...dots.map(([x]) => x)), n = Math.ceil((first - last) / EVERY_M), wide = (first - last) / n;
    for (let i = 0; i < n; i += 1) { const x = last + (i + 0.5) * wide, its = dots.filter(d => Math.abs(d[0] - x) <= wide / 2 + 0.3); out.push(x, Math.max(wide / 2, ...its.map(d => Math.hypot(d[0] - x, d[1]))) + 0.05); }
    covers.set(type, out);
  }
  return covers.get(type);
}

function isWide(plan, others, p, type) {
  const cover = coverOf(type), a = p.h * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < cover.length; i += 2) if (farFrom(plan, others, p.f + cover[i] * c, p.r + cover[i] * s) < cover[i + 1] + ROOM_M) return false;
  return true;
}

module.exports = { isWide, farFrom };
