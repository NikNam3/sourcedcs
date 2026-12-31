'use strict';

// How far it is from each square of the deck to the nearest parked jet: a quick answer for most places, before the outlines are compared (way-room.js). Pure.
//   squaresOf(others)   the same for the same array, which must not change: { isFar, isPointFar, hasPilots }
//     isFar(p, type, m)     true: a jet of that type at p is m metres and more from all of them, by the true outlines; false: not sure, look closely
//     isPointFar(f, r, m)   the same for a point
// A square is worked out when it is first asked for, and holds for the one tow it was made for. Jets with a pilot are not in it.

const { trueFrom, WHOLE } = require('./outline.js');

const MOST_M = 8, REACH_M = 10, SIDE = 512, OFF = 256, HALF_DIAGONAL_M = Math.SQRT1_2; // farther than that is far enough; no part of a jet is farther from its middle
const PARTS_M = 2.5;                                                                     // a jet is covered by circles on its length, one for each such piece

// one sheet for all tows; what another tow wrote on it counts as empty
const sheet = new Float32Array(SIDE * SIDE), writtenBy = new Uint32Array(SIDE * SIDE); let tows = 0;

/** Circles on its length that cover all of it: [ahead of the middle, radius]. */
const covers = new Map();
function coverOf(type) {
  if (covers.has(type)) return covers.get(type);
  const whole = WHOLE[type] ?? WHOLE.F14, half = whole.slice(0, whole.length / 2), xs = half.map(([x]) => x), from = Math.min(...xs), long = Math.max(...xs) - from, n = Math.ceil(long / PARTS_M), out = [];
  for (let i = 0; i < n; i += 1) { // the widest it is in that piece: at a corner, or where the piece begins and ends
    const a = from + long * i / n, b = from + long * (i + 1) / n, middle = (a + b) / 2; let most = 0;
    const at = (x, y) => { most = Math.max(most, Math.hypot(x - middle, y)); };
    for (let k = 0; k < half.length; k += 1) { const [x, y] = half[k]; if (x >= a && x <= b) at(x, y); const next = half[k + 1]; if (next) for (const c of [a, b]) if ((x - c) * (next[0] - c) < 0) at(c, y + (next[1] - y) * (c - x) / (next[0] - x)); }
    out.push([middle, most]);
  }
  covers.set(type, out); return out;
}

const made = new WeakMap();
function squaresOf(others) { if (!made.has(others)) made.set(others, make(others)); return made.get(others); }
function make(others) {
  const cold = others.filter(o => o.unit === undefined || o.unit === null), tow = (tows += 1);
  /** From anywhere in that square, at least so far. */
  function least(i, j) {
    const key = (i + OFF) * SIDE + j + OFF; if (writtenBy[key] === tow) return sheet[key];
    let m = MOST_M; for (const o of cold) { const f = o.f - i, r = o.r - j; if (f * f + r * r < (REACH_M + MOST_M) ** 2) m = Math.min(m, trueFrom(o, { f: i, r: j }, MOST_M)); }
    sheet[key] = m - HALF_DIAGONAL_M; writtenBy[key] = tow; return sheet[key];
  }
  function isFar(p, type, m) {
    const c = Math.cos(p.h * Math.PI / 180), s = Math.sin(p.h * Math.PI / 180);
    for (const [x, radius] of coverOf(type)) if (least(Math.round(p.f + x * c), Math.round(p.r + x * s)) < radius + m) return false;
    return true;
  }
  const isPointFar = (f, r, m) => least(Math.round(f), Math.round(r)) >= m;
  return { isFar, isPointFar, hasPilots: cold.length < others.length };
}

module.exports = { squaresOf };
