'use strict';

// Where a jet on a tow bar has room on a flight deck (docs/adr/0229). Pure. A query q { plan, from, to, type, others, isShut } as way.js has it.
//   roomFor(q)  p => whether it may be at p { f, r, h } · isPointFree(q)  the same roughly, for a point without a heading
//   turn(from, to)  degrees, the short way round · ahead(p, metres)

const G = require('./geometry.js');
const { TYPES } = require('./types.js');

const CIRCLES_M = Object.freeze([-5, 0, 5]); // a jet is three circles on its length
const WHEELS_M = Object.freeze([[5.5, 0], [-2, 2.8], [-2, -2.8]]); // ahead and right: they stay on the deck, a metre and more from its edge; its tail may hang over it
const SPARE_M = 0.4;
const NEAR_END_M = 2;

const rad = (deg) => deg * Math.PI / 180;
const turn = (from, to) => ((to - from) % 360 + 540) % 360 - 180;
const ahead = (p, m) => ({ f: p.f + m * Math.cos(rad(p.h)), r: p.r + m * Math.sin(rad(p.h)), h: p.h });
const circlesOf = (p) => CIRCLES_M.map(m => ahead(p, m));
const nearest = (as, bs) => Math.min(...as.flatMap(a => bs.map(b => G.gap(a, b))));

const decks = new WeakMap(); // plan -> a cell of half a metre -> whether it is on the deck: asked too often to work it out each time
function isOnDeck(plan, { f, r }) {
  if (!decks.has(plan)) decks.set(plan, new Map());
  const known = decks.get(plan), i = Math.round(f * 2), j = Math.round(r * 2), key = i * 1000 + j;
  let is = known.get(key);
  if (is === undefined) known.set(key, is = G.isOnDeck(plan, { f: i / 2, r: j / 2 }));
  return is;
}
/** The island's outline as points. */
const wallsOf = ({ island }) => island.flatMap(([f, r], i) => { const [x, y] = island[(i + 1) % island.length], n = Math.ceil(Math.hypot(x - f, y - r) / 2); return Array.from({ length: n }, (_, k) => ({ f: f + (x - f) * k / n, r: r + (y - r) * k / n })); });
const beside = (p, [m, right]) => { const at = ahead(p, m); return { f: at.f - right * Math.sin(rad(p.h)), r: at.r + right * Math.cos(rad(p.h)) }; };
const areWheelsOn = (plan, p) => WHEELS_M.every(w => isOnDeck(plan, beside(p, w)));
const isWithin = (a, b, m) => (a.f - b.f) ** 2 + (a.r - b.r) ** 2 < m * m;

/** Whether a jet may be at p. Beside what it is parked next to, at either end, it may be as near on its way. */
function roomFor({ plan, from, to, type, others, isShut }) {
  const half = TYPES[type].halfWidthM, ends = [circlesOf(from), circlesOf(to)], near = [from, to];
  const all = others.map((o) => {
    const circles = circlesOf(o), needed = half + (TYPES[o.type]?.halfWidthM ?? TYPES.F14.halfWidthM) + SPARE_M;
    return { o, circles, needed: Math.min(needed, ...ends.map(e => nearest(e, circles) - 0.2)) };
  });
  const walls = wallsOf(plan), byWall = Math.min(half + SPARE_M, ...ends.map(e => nearest(e, walls) - 0.2));
  return (p) => {
    if (!areWheelsOn(plan, p) && !near.some(e => G.gap(e, p) < NEAR_END_M && !areWheelsOn(plan, e))) return false;
    if (isShut(p) && !near.some(e => G.gap(e, p) < NEAR_END_M)) return false;
    if (walls.some(w => isWithin(w, p, 5 + byWall) && circlesOf(p).some(c => isWithin(w, c, byWall)))) return false;
    const close = all.filter(({ o, needed }) => isWithin(o, p, 2 * 5 + needed));
    if (!close.length) return true;
    const mine = circlesOf(p);
    return close.every(({ circles, needed }) => mine.every(a => circles.every(b => !isWithin(a, b, needed))));
  };
}

/** For a point: the middle of a jet of any heading. */
function isPointFree({ plan, from, to, type, others, isShut }) {
  const half = TYPES[type].halfWidthM, taken = [...others.flatMap(circlesOf), ...wallsOf(plan)];
  return (p) => [from, to].some(e => isWithin(e, p, 9)) || (isOnDeck(plan, p) && !taken.some(c => isWithin(c, p, half + 3)) && !isShut(p));
}

module.exports = { roomFor, isPointFree, turn, ahead };
