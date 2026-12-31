'use strict';

// The true outline of an aircraft seen from above, wings folded, and how near two of them are (docs/adr/0233). Pure.
//   isOver(a, opening, m)      any part of it is over that opening in the deck, [[f, r], …], or nearer than m metres to its edge
//   fromOutline(a, p)          metres from it to a point, negative: the point is under it
//   isPointNearer(a, p, m)     whether a point is, as fromOutline(a, p) < m, quicker
//   isNearer(a, b, m)  · gapOf(a, b)        metres between two { f, r, h, type }, from 2 m on about; negative: so deep a corner of one is in the other
// The circles of way-room.js are quick and somewhat too wide in the middle, too narrow at the wings' corners and the tail. They say who may be near, this says whether.
// Sizes as published, the corners between them drawn by eye; DCS's own shapes are not measured, nor how far its point of each is from the middle.

const { isInside, toEdge } = require('./geometry.js');

/** Half an outline, from the nose back: [ahead of the middle, to the side]. */
const HALF = Object.freeze({
  E2: [[8.8, 0.5], [8, 1.2], [2.5, 1.2], [2.5, 4.47], [-4.5, 4.47], [-5.2, 1.2], [-6, 3.95], [-8.8, 3.95]],                 // 17.6 m long, 8.9 wide, tail 7.9
  F14: [[9.55, 0.2], [6, 1], [2.5, 2.3], [-5.5, 5.08], [-7.5, 5.08], [-9.5, 3.5]],                                             // 19.1, wings swept back over the tail 10.2
  S3: [[8.15, 0.6], [7, 1.1], [2.5, 1.2], [2.5, 4.5], [-2, 4.5], [-2.5, 1.1], [-5.5, 1], [-6, 4.1], [-8.1, 4.1]],              // 16.3, 9.0, tail 8.2
  FA18: [[8.55, 0.2], [5, 1], [1.5, 1.6], [0, 4.2], [-3.5, 4.2], [-4, 1.7], [-5.8, 3.3], [-8.5, 3.3]],                         // 17.1, 8.4, tail 6.6
  S3_OPEN: [[8.15, 0.6], [7, 1.1], [2.5, 1.2], [1.5, 10.45], [-1.5, 10.45], [-2.5, 1.1], [-5.5, 1], [-6, 4.1], [-8.1, 4.1]],    // crc-sync's tanker on its way to a catapult: 20.9 with its wings open
  H60: [[6.3, 1.2], [-6.3, 1.2], [-6.3, 1.7], [-8, 1.7]],                                                                       // its rotor folded back
});
const WHOLE = Object.fromEntries(Object.entries(HALF).map(([type, half]) => [type, [...half, ...half.map(([x, y]) => [x, -y])]]));
/** One side of each, closed along its middle: what is on the other side is looked at as on this one. */
const SIDE = Object.fromEntries(Object.entries(HALF).map(([type, half]) => [type, [[half[0][0], 0], ...half, [half.at(-1)[0], 0]]]));
const BOX = Object.fromEntries(Object.entries(HALF).map(([type, half]) => [type, { fromX: Math.min(...half.map(([x]) => x)), toX: Math.max(...half.map(([x]) => x)), toY: Math.max(...half.map(([, y]) => y)) }]));
const FAR_M = 2; // from there on the box round it is exact enough

/** From a point beside an aircraft, in its own frame, to its outline; negative: in it. */
function toOutline(x, y, side, { fromX, toX, toY }) {
  const byBox = Math.hypot(Math.max(fromX - x, 0, x - toX), Math.max(0, y - toY));
  if (byBox > FAR_M) return byBox;
  let least = Infinity, isIn = false;
  for (let i = 1; i < side.length; i += 1) {
    const [a, b] = side[i - 1], [c, d] = side[i], u = c - a, v = d - b, t = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / (u * u + v * v)));
    least = Math.min(least, (x - a - t * u) ** 2 + (y - b - t * v) ** 2);
    if ((a > x) !== (c > x) && y < b + v * (x - a) / u) isIn = !isIn; // the edges over it
  }
  return isIn ? -Math.sqrt(least) : Math.sqrt(least);
}

/** The nearest of the corners of a to b; below `enough` the first one will do, and those that are farther are not looked at closely. */
function nearest(a, b, enough = -Infinity) {
  const turned = (a.h - b.h) * Math.PI / 180, c = Math.cos(turned), s = Math.sin(turned), at = b.h * Math.PI / 180;
  const f = (a.f - b.f) * Math.cos(at) + (a.r - b.r) * Math.sin(at), r = (a.r - b.r) * Math.cos(at) - (a.f - b.f) * Math.sin(at);
  const type = SIDE[b.type] ? b.type : 'F14', side = SIDE[type], box = BOX[type];
  let least = Infinity;
  for (const [x, y] of WHOLE[a.type] ?? WHOLE.F14) {
    const u = f + x * c - y * s, v = Math.abs(r + x * s + y * c);
    if (enough !== -Infinity && (box.fromX - u >= enough || u - box.toX >= enough || v - box.toY >= enough)) continue;
    least = Math.min(least, toOutline(u, v, side, box));
    if (least < enough) return least;
  }
  return least;
}

const gapOf = (a, b) => Math.min(nearest(a, b), nearest(b, a));

/** Whether they are nearer than m metres, 2 at the most: quicker than gapOf. */
const isNearer = (a, b, m) => !isSurelyClear(a, b, m) && (nearest(a, b, m) < m || nearest(b, a, m) < m);

// How far it is to each type's outline, once for all by half a metre in its own frame: most places are plainly clear, and nothing exact is asked there.
const FIELD_M = 0.5, FIELD_X = 24, FIELD_Y = 20, OFF_M = FIELD_M * Math.SQRT1_2; // from a place to the middle of its square at the most
const FIELDS = new Map(), COVERS = new Map();
function fieldOf(type) {
  if (!FIELDS.has(type)) {
    const wide = FIELD_Y / FIELD_M + 1, all = new Float32Array((2 * FIELD_X / FIELD_M + 1) * wide);
    for (let i = 0; i <= 2 * FIELD_X / FIELD_M; i += 1) for (let j = 0; j < wide; j += 1) all[i * wide + j] = trueDistance(i * FIELD_M - FIELD_X, j * FIELD_M, SIDE[type]);
    FIELDS.set(type, all);
  }
  return FIELDS.get(type);
}
const trueDistance = (x, y, side) => toOutline(x, y, side, { fromX: -Infinity, toX: Infinity, toY: Infinity }); // never by the box
const WIDE = FIELD_Y / FIELD_M + 1;
/** In the frame of one of that type: metres to its outline, OFF_M wrong at the most; beyond the field so far as its edge is. */
function about(field, x, y) {
  const i = Math.round((x + FIELD_X) / FIELD_M), j = Math.round(Math.abs(y) / FIELD_M);
  return field[Math.max(0, Math.min(2 * FIELD_X / FIELD_M, i)) * WIDE + Math.min(WIDE - 1, j)];
}
const PARTS = 6;
/** Circles on its middle line over all of it: [ahead, reach]. */
function coverOf(type) {
  if (!COVERS.has(type)) {
    const half = HALF[type], from = Math.min(...half.map(([x]) => x)), to = Math.max(...half.map(([x]) => x)), long = (to - from) / PARTS;
    const widest = (a, b) => { let most = 0; const at = [[half[0][0], 0], ...half, [half.at(-1)[0], 0]]; for (let n = 1; n < at.length; n += 1) { const [p, q] = [at[n - 1], at[n]], lo = Math.max(a, Math.min(p[0], q[0])), hi = Math.min(b, Math.max(p[0], q[0])); if (lo > hi) continue; const y = (x) => (p[0] === q[0] ? Math.max(p[1], q[1]) : p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0])); most = Math.max(most, y(lo), y(hi)); } return most; };
    COVERS.set(type, Array.from({ length: PARTS }, (_, n) => [from + long * (n + 0.5), Math.hypot(long / 2, widest(from + long * n, from + long * (n + 1)))]));
  }
  return COVERS.get(type);
}
/** Not nearer than m, 2 at the most, for sure; false says nothing. */
function isSurelyClear(a, b, m) {
  const typeA = SIDE[a.type] ? a.type : 'F14', typeB = SIDE[b.type] ? b.type : 'F14', field = fieldOf(typeB), h = b.h * Math.PI / 180, c = Math.cos(h), s = Math.sin(h), df = a.f - b.f, dr = a.r - b.r, x = df * c + dr * s, y = dr * c - df * s, t = (a.h - b.h) * Math.PI / 180, cx = Math.cos(t), sx = Math.sin(t);
  for (const [ahead, reach] of coverOf(typeA)) if (about(field, x + ahead * cx, y + ahead * sx) - OFF_M - reach < m) return false;
  return true;
}
/** Whether a point is nearer to it than m, 2 at the most: as fromOutline(a, p) < m, exact only near the line. */
function isPointNearer(a, p, m) {
  const type = SIDE[a.type] ? a.type : 'F14', h = a.h * Math.PI / 180, c = Math.cos(h), s = Math.sin(h), f = p.f - a.f, r = p.r - a.r, x = f * c + r * s, y = Math.abs(r * c - f * s), d = about(fieldOf(type), x, y);
  if (d - OFF_M >= m) return false;
  if (d + OFF_M < m && Math.abs(x) < FIELD_X && y < FIELD_Y) return true;
  return toOutline(x, y, SIDE[type], BOX[type]) < m;
}

/** From an aircraft { f, r, h, type } to a point; negative: it is under it. */
function fromOutline(a, p) {
  const c = Math.cos(a.h * Math.PI / 180), s = Math.sin(a.h * Math.PI / 180), type = SIDE[a.type] ? a.type : 'F14', f = p.f - a.f, r = p.r - a.r;
  return toOutline(f * c + r * s, Math.abs(r * c - f * s), SIDE[type], BOX[type]);
}

const LONG_M = 10; // no part of any is farther from its middle

function isOver(a, opening, m) {
  const isIn = isInside(opening, a);
  if (!isIn && toEdge(opening, a) > LONG_M + m) return false;
  const c = Math.cos(a.h * Math.PI / 180), s = Math.sin(a.h * Math.PI / 180), type = SIDE[a.type] ? a.type : 'F14';
  return isIn || WHOLE[type].some(([x, y]) => { const p = { f: a.f + x * c - y * s, r: a.r + x * s + y * c }; return isInside(opening, p) || toEdge(opening, p) < m; })
    || opening.some(([f, r]) => toOutline((f - a.f) * c + (r - a.r) * s, Math.abs((r - a.r) * c - (f - a.f) * s), SIDE[type], BOX[type]) < m);
}

module.exports = { gapOf, isNearer, isPointNearer, isOver, fromOutline };
