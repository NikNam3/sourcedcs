'use strict';

// The true outline of an aircraft seen from above, wings folded, and how near two of them are (docs/adr/0233). Pure.
//   isOver(a, opening, m)      any part of it is over that opening in the deck, [[f, r], …], or nearer than m metres to its edge
//   fromOutline(a, p)          metres from it to a point, negative: the point is under it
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
function toOutline(x, y, side, { fromX, toX, toY }, farM = FAR_M) {
  const byBox = Math.hypot(Math.max(fromX - x, 0, x - toX), Math.max(0, y - toY));
  if (byBox > farM) return byBox;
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
const isNearer = (a, b, m) => nearest(a, b, m) < m || nearest(b, a, m) < m;

/** From an aircraft { f, r, h, type } to a point; negative: it is under it. */
function fromOutline(a, p) {
  const c = Math.cos(a.h * Math.PI / 180), s = Math.sin(a.h * Math.PI / 180), type = SIDE[a.type] ? a.type : 'F14', f = p.f - a.f, r = p.r - a.r;
  return toOutline(f * c + r * s, Math.abs(r * c - f * s), SIDE[type], BOX[type]);
}

/** The same by its true outline as far as `most` metres; farther than that, at least that far. */
function trueFrom(a, p, most) {
  const c = Math.cos(a.h * Math.PI / 180), s = Math.sin(a.h * Math.PI / 180), type = SIDE[a.type] ? a.type : 'F14', f = p.f - a.f, r = p.r - a.r;
  return toOutline(f * c + r * s, Math.abs(r * c - f * s), SIDE[type], BOX[type], most);
}

/** Metres between two by their true outlines, as far as `most`. */
const trueGap = (a, b, most) => Math.min(...[[a, b], [b, a]].map(([x, y]) => { const c = Math.cos(x.h * Math.PI / 180), s = Math.sin(x.h * Math.PI / 180); return Math.min(...(WHOLE[x.type] ?? WHOLE.F14).map(([u, v]) => trueFrom(y, { f: x.f + u * c - v * s, r: x.r + u * s + v * c }, most))); }));

const isManned = (o) => o.unit !== undefined && o.unit !== null;
/** From one with a pilot: his wings may open at any time. */
const spreadFrom = (o, p) => Math.hypot(o.f - p.f, o.r - p.r) - SPREAD_M;
const SPREAD_M = 12;

const LONG_M = 10; // no part of any is farther from its middle

function isOver(a, opening, m) {
  const isIn = isInside(opening, a);
  if (!isIn && toEdge(opening, a) > LONG_M + m) return false;
  const c = Math.cos(a.h * Math.PI / 180), s = Math.sin(a.h * Math.PI / 180), type = SIDE[a.type] ? a.type : 'F14';
  return isIn || WHOLE[type].some(([x, y]) => { const p = { f: a.f + x * c - y * s, r: a.r + x * s + y * c }; return isInside(opening, p) || toEdge(opening, p) < m; })
    || opening.some(([f, r]) => toOutline((f - a.f) * c + (r - a.r) * s, Math.abs((r - a.r) * c - (f - a.f) * s), SIDE[type], BOX[type]) < m);
}

module.exports = { gapOf, isNearer, isOver, fromOutline, trueFrom, trueGap, HALF, isManned, spreadFrom };
