'use strict';

// Where a jet on a tow bar has room on a flight deck (docs/adr/0229). Pure. A query q { plan, from, to, type, others, isShut } as way.js has it.
//   roomFor(q)  p => whether it may be at p { f, r, h } · isPointFree(q)  the same roughly, for a point without a heading
//   areWheelsOn(plan, p)  all three on the deck · inboard(plan, p)  p, or the nearest place farther in where they are; null: none is near
//   hullOf(o)  circles [{ f, r, reach }] an aircraft fills: one with a pilot (it has a `unit`) always with its wings open, they may open at any time
//   circlesOf(p)  the middles of the three circles
//   isTouching(p, o, ends)   a cold jet at p touches o { f, r, h, type }, by their true outlines (outline.js), nearer than APART_M; a pilot's by the circle of its open wings; no touch where it stands as
//                near to it at one of its `ends`: HANDLER may have parked it so
//   turn(from, to)  degrees, the short way round · ahead(p, metres)

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { gapOf } = require('./outline.js');

const CIRCLES_M = Object.freeze([-5, 0, 5]); // a jet is three circles on its length
const WHEELS_M = Object.freeze([[5.5, 0], [-2, 2.8], [-2, -2.8]]); // ahead and right: they stay on the deck, a metre and more from its edge; its tail may hang over it
const SPARE_M = 0.4;
const CORNER_M = 1.3;       // so far a wing's corner reaches out of the circles
const APART_M = 0.5;        // between the true outlines of two cold jets, always: parked, on a way and where a tow stops. DCS's own shapes are not measured
const FROM_PILOT_M = 2.2;  // a tow is held where it comes nearer than 2 m to a pilot's aircraft (rolling.js): no way leads there
const PLANNED_M = 1;        // so far apart a way is planned: it is looked at every two metres and comes nearer between; less beside one that is parked nearer to an end of it
const LESS_M = 0.02;        // ways are kept to the centimetre
const BY_END_M = 10;        // so far from an end of its way what is nearer there counts
const TOO_FAR_M = 21;       // from middle to middle, wings folded
const BETWEEN_M = 0.5;
const NEAR_END_M = 2;
const FROM_EDGE_M = 8;      // one that stands with a wheel over the edge gets away from it on so many metres
const INBOARD_M = 5;

const rad = (deg) => deg * Math.PI / 180;
const turn = (from, to) => ((to - from) % 360 + 540) % 360 - 180;
const ahead = (p, m) => ({ f: p.f + m * Math.cos(rad(p.h)), r: p.r + m * Math.sin(rad(p.h)), h: p.h });
const circlesOf = (p) => CIRCLES_M.map(m => ahead(p, m));
const isManned = (o) => o.unit !== undefined && o.unit !== null;
function hullOf(o) {
  const { halfWidthM, halfSpreadM } = TYPES[o.type] ?? TYPES.F14;
  return circlesOf(o).map(({ f, r }, i) => ({ f, r, reach: isManned(o) && CIRCLES_M[i] === 0 ? halfSpreadM : halfWidthM }));
}
const nearest = (as, bs) => Math.min(...as.flatMap(a => bs.map(b => G.gap(a, b))));
/** How near a cold one may come to that: as near as at the nearest of `ends`, if that is less than m. */
const leastTo = (o, type, ends, m) => { const by = ends.map(e => ({ e, least: gapOf({ ...e, type }, o) - LESS_M })).filter(b => b.least < m); return (p) => Math.min(m, ...by.filter(({ e }) => G.gap(e, p) < BY_END_M).map(b => b.least)); };
function isTouching(p, o, ends = []) {
  if (G.gap(p, o) >= TOO_FAR_M) return false;
  const hull = hullOf(o), isClose = hullOf(p).some(a => hull.some(b => G.gap(a, b) < a.reach + b.reach + (isManned(o) ? 0 : CORNER_M)));
  return isClose && (isManned(o) || gapOf(p, o) < leastTo(o, p.type, ends, APART_M)(p));
}

const decks = new WeakMap(); // plan -> a cell of a quarter of a metre -> whether all of it is on the deck: asked too often to work it out each time
function isOnDeck(plan, { f, r }) {
  if (!decks.has(plan)) decks.set(plan, new Map());
  const known = decks.get(plan), i = Math.round(f * 4), j = Math.round(r * 4), key = i * 1000 + j;
  let is = known.get(key);
  if (is === undefined) known.set(key, is = [-0.125, 0.125].every(x => [-0.125, 0.125].every(y => G.isOnDeck(plan, { f: i / 4 + x, r: j / 4 + y }))));
  return is;
}
/** The island's outline as points. */
const wallsOf = ({ island }) => island.flatMap(([f, r], i) => { const [x, y] = island[(i + 1) % island.length], n = Math.ceil(Math.hypot(x - f, y - r) / 2); return Array.from({ length: n }, (_, k) => ({ f: f + (x - f) * k / n, r: r + (y - r) * k / n })); });
const beside = (p, [m, right]) => { const at = ahead(p, m); return { f: at.f - right * Math.sin(rad(p.h)), r: at.r + right * Math.cos(rad(p.h)) }; };
const wheelsOff = (plan, p) => WHEELS_M.filter(w => !isOnDeck(plan, beside(p, w))).length;
const areWheelsOn = (plan, p) => wheelsOff(plan, p) === 0;
/** To the centimetre, for where one stays: on a way the cell is near enough. */
const mayStandAt = (plan, p) => WHEELS_M.every(w => G.isOnDeck(plan, beside(p, w)));

/** p => whether its wheels are on the deck there; one that stands with one over the edge gets away from it. */
function onWheels({ plan, from, to }) {
  const near = [from, to], over = near.map(e => wheelsOff(plan, e));
  return (p) => { const off = wheelsOff(plan, p); return off === 0 || near.some((e, i) => over[i] >= off && G.gap(e, p) < FROM_EDGE_M); };
}

function inboard(plan, p) {
  for (let m = 0; m <= INBOARD_M; m += 0.5) {
    const near = [{ ...p, r: p.r - Math.sign(p.r) * m }, { ...p, f: p.f - Math.sign(p.f) * m }].find(q => areWheelsOn(plan, q));
    if (near) return near;
  }
  return null;
}

const isWithin = (a, b, m) => (a.f - b.f) ** 2 + (a.r - b.r) ** 2 < m * m;

/** Whether a jet may be at p. Between cold ones the true outlines count; beside what it is parked next to, at either end, it may be as near on its way. Beside a pilot's, or one left between the places (`isLoose`), only where it starts. */
function roomFor({ plan, from, to, type, others, isShut }) {
  const half = TYPES[type].halfWidthM, ends = [circlesOf(from), circlesOf(to)], near = [from, to], isOn = onWheels({ plan, from, to });
  const all = others.map((o) => {
    const hull = hullOf(o), isOpen = isManned(o), least = isOpen ? null : leastTo(o, type, o.isLoose ? [from] : [from, to], PLANNED_M);
    const circles = hull.map(c => ({ ...c, needed: half + c.reach + (isOpen ? FROM_PILOT_M : CORNER_M), atStart: isOpen ? nearest(ends[0], [c]) - 0.2 : Infinity }));
    return { o, isOpen, least, circles, needed: Math.max(...circles.map(c => c.needed)) };
  });
  const walls = wallsOf(plan), byWall = Math.min(half + SPARE_M, ...ends.map(e => nearest(e, walls) - 0.2));
  return (p) => {
    if (!isOn(p)) return false;
    if (isShut(p) && !near.some(e => G.gap(e, p) < NEAR_END_M)) return false;
    if (walls.some(w => isWithin(w, p, 5 + byWall) && circlesOf(p).some(c => isWithin(w, c, byWall)))) return false;
    const close = all.filter(({ o, needed }) => isWithin(o, p, 2 * 5 + needed));
    if (!close.length) return true;
    const mine = circlesOf(p), isStart = G.gap(from, p) < BY_END_M;
    return close.every(({ o, isOpen, least, circles }) => mine.every(a => circles.every(b => !isWithin(a, b, isStart ? Math.min(b.needed, b.atStart) : b.needed))) || (!isOpen && gapOf({ ...p, type }, o) >= least(p)));
  };
}

/** Whether a way found every two metres keeps clear of the cold ones between them too, where a tail swings out, and on the deck: legs => looked at every half metre. */
function clearBetween({ plan, from, to, type, others }) {
  const isOn = onWheels({ plan, from, to });
  const all = others.filter(o => !isManned(o)).map(o => ({ o, least: leastTo(o, type, o.isLoose ? [from] : [from, to], APART_M) }));
  const isClear = (p) => isOn(p) && all.every(({ o, least }) => !isWithin(o, p, TOO_FAR_M) || gapOf({ ...p, type }, o) >= least(p));
  return (legs) => legs.every(leg => leg.every((b, i) => {
    if (i === 0) return true;
    const a = leg[i - 1], n = Math.ceil(G.gap(a, b) / BETWEEN_M), by = turn(a.h, b.h);
    return Array.from({ length: n }, (_, k) => (k + 1) / n).every(x => isClear({ f: a.f + (b.f - a.f) * x, r: a.r + (b.r - a.r) * x, h: a.h + by * x }));
  }));
}

/** For a point: the middle of a jet of any heading. */
function isPointFree({ plan, from, to, type, others, isShut }) {
  const half = TYPES[type].halfWidthM, taken = [...others.flatMap(circlesOf), ...wallsOf(plan)];
  return (p) => [from, to].some(e => isWithin(e, p, 9)) || (isOnDeck(plan, p) && !taken.some(c => isWithin(c, p, half + 3)) && !isShut(p));
}

module.exports = { circlesOf, hullOf, isTouching, roomFor, clearBetween, onWheels, isPointFree, areWheelsOn, mayStandAt, inboard, turn, ahead };
