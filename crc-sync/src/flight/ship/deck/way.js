'use strict';

// The way of a jet on a tow bar over a flight deck: pulled ahead or pushed back, in curves it can take, clear of what stands there (docs/adr/0229). Pure.
//   findWay({ plan, from, to, type, others, isShut, towed, isQuick })  [[{ f, r, h }, …], …]: legs, it stands still between two; null: there is none now
//     others    [{ f, r, h, type }] all that stands there, or will · towed  [{ legs, alongM }] those on their way: it meets none of them · isShut(p)  its middle may not come there (a landing area in use, an elevator that is down)
//     isQuick   not searched: that may take half a second
//   wayOf(jet) · lengthOf(legs) · towedMs(legs)  how long it takes · alongAfter(legs, ms)  how far it is by then · along(legs, metres)  { f, r, h } so far along
// What a crew would do is tried first, the shortest first: straight out of its place, a curve, straight over the deck, a curve, and pushed back into the
// new place, or pulled into it. Only where nothing of that has room the deck is searched (way-search.js).

const G = require('./geometry.js');
const { roomFor, clearBetween, turn, ahead } = require('./way-room.js');
const { TURN_M, search, straighten } = require('./way-search.js');

const STEP_M = 1.5, ROUGH_M = 7;
const RADII_M = Object.freeze([TURN_M, 11, 16]);
const OUT_M = Object.freeze([0, 5, 10, 16, -6, -12, -20]);   // first straight ahead, or pushed back,
const OUT_DEG = Object.freeze([-60, -35, 35, 60]);           // or round what stands before it
const BACK_M = Object.freeze([6, 11, 17]);                   // pushed straight into its place at the end
const BACK_DEG = Object.freeze([0, 40, -40, 75, -75]);       // and before that round a curve
const LANE_M = Object.freeze([15, 35, 55, 75, 95]);          // or a long way up a narrow deck, turned round where it is wide
const PUSHED = 1.6, LEG_M = 8, TIGHT_M = 3;                  // what counts as longer: pushed instead of pulled; a stop; the tightest curves
const EVERY_MS = 2000, APART_M = 22, MEETINGS = 10;          // two tows under way are looked at so often, and never nearer; so many ways are tried for that
const TAKEN_M = 9;
const FAST_MS = 2, STOP_MS = 5000;    // metres a second; for every leg, to start and to stop

const rad = (deg) => deg * Math.PI / 180;
const mod = (deg) => ((deg % 360) + 360) % 360;

/** Round a curve from p: `deg` to the right (more than 0) or left, going ahead. */
function round(p, deg, radius) {
  const by = 2 * radius * Math.sin(rad(Math.abs(deg)) / 2), way = rad(p.h + deg / 2);
  return { f: p.f + by * Math.cos(way), r: p.r + by * Math.sin(way), h: p.h + deg };
}

/** The four ways from p to q by a curve, a straight and a curve: [{ first, straight, last, radius }], degrees and metres. */
function curvesTo(p, q, radius) {
  return [[1, 1], [-1, -1], [1, -1], [-1, 1]].flatMap(([a, b]) => {
    const middle = (o, side) => ({ f: o.f - side * radius * Math.sin(rad(o.h)), r: o.r + side * radius * Math.cos(rad(o.h)) });
    const [m, n] = [middle(p, a), middle(q, b)], apart = G.gap(m, n), across = a === b ? 0 : 2 * radius;
    if (apart < across || apart < 0.01) return [];
    const course = Math.atan2(n.r - m.r, n.f - m.f) * 180 / Math.PI + a * Math.asin(across / apart) * 180 / Math.PI;
    return [{ first: a * mod(a * (course - p.h)), straight: Math.sqrt(apart ** 2 - across ** 2), last: b * mod(b * (q.h - course)), radius }];
  });
}

/** The places of such a way, or null at the first one where it may not be. */
function placesOf(p, { first, straight, last, radius }, stepM, isRoom) {
  const out = [], a = round(p, first, radius), b = ahead(a, straight);
  const go = (metres, at) => { const n = Math.ceil(metres / stepM); for (let i = 1; i <= n; i += 1) { const q = at(i / n); if (!isRoom(q)) return false; out.push(q); } return true; };
  const arc = (from, deg) => go(rad(Math.abs(deg)) * radius, k => round(from, deg * k, radius));
  return arc(p, first) && go(straight, k => ahead(a, straight * k)) && arc(b, last) ? out : null;
}

const straight = (p, metres) => Array.from({ length: Math.ceil(Math.abs(metres) / STEP_M) }, (_, i, all) => ahead(p, metres * (i + 1) / Math.ceil(Math.abs(metres) / STEP_M)));

/** The ends of the pull over the deck: { at, back: the places from there back to `to`, metres }. */
function endsAt(to) {
  const pushed = BACK_M.flatMap((m) => {
    const out = [to, ...straight(to, m)], round8 = (deg) => (deg === 0 ? [] : Array.from({ length: 8 }, (_, i) => round(out.at(-1), deg * (i + 1) / 8, TURN_M)));
    const near = BACK_DEG.map(deg => ({ all: [...out, ...round8(deg)], metres: m + rad(Math.abs(deg)) * TURN_M }));
    const far = [0, 180].map(h => turn(to.h, h)).filter(deg => Math.abs(deg) < 91).flatMap((deg) => {
      const all = [...out, ...round8(deg)];
      return LANE_M.map(lane => ({ all: [...all, ...straight(all.at(-1), lane)], metres: m + rad(Math.abs(deg)) * TURN_M + lane }));
    });
    return [...near, ...far];
  });
  return [{ at: to, back: [], metres: 0 }, ...pushed.map(({ all, metres }) => ({ at: all.at(-1), back: all.slice(0, -1).reverse(), metres }))];
}

/** Where one is at each look, from so far along. */
function looks(legs, fromM = 0) {
  const long = lengthOf(legs), perLook = long * EVERY_MS / Math.max(1, towedMs(legs)), out = [];
  for (let m = fromM; m < long; m += perLook) out.push(along(legs, m));
  return out;
}

/** Whether it comes near one that is under way; what has arrived stands with `others`. */
function isMeeting(legs, towed) {
  if (!towed.length) return false;
  const mine = looks(legs);
  return towed.some(t => looks(t.legs, t.alongM).some((p, i) => G.gap(p, mine[i] ?? legs.at(-1).at(-1)) < APART_M));
}

/** By plain curves, or null. */
function crewsWay(q) {
  const isRoom = roomFor(q), isClear = clearBetween(q), tries = [];
  let met = 0;
  const outs = [...OUT_M.map(m => ({ m, places: straight(q.from, m) })), ...OUT_DEG.map(deg => ({ m: rad(Math.abs(deg)) * TURN_M, places: Array.from({ length: 6 }, (_, i) => round(q.from, deg * (i + 1) / 6, TURN_M)) }))].filter(({ places }) => places.every(isRoom)), ends = endsAt(q.to).filter(e => [e.at, ...e.back].every(isRoom));
  for (const { m, places } of outs) for (const end of ends) for (const radius of RADII_M) {
    const start = places.at(-1) ?? q.from;
    for (const c of curvesTo(start, end.at, radius)) {
      const pulled = c.straight + rad(Math.abs(c.first) + Math.abs(c.last)) * radius;
      tries.push({ places, m, start, end, c, cost: pulled + (m < 0 ? -m * PUSHED + LEG_M : m) + end.metres * PUSHED + (end.metres > 0 ? LEG_M : 0) + (radius === TURN_M ? TIGHT_M : 0) });
    }
  }
  for (const { places, m, start, end, c } of tries.sort((a, b) => a.cost - b.cost)) {
    const over = placesOf(start, c, ROUGH_M, isRoom) && placesOf(start, c, STEP_M, isRoom);
    if (!over) continue;
    const pulled = [...(m < 0 ? [start] : [q.from, ...places]), ...over];
    const legs = [...(m < 0 ? [[q.from, ...places]] : []), pulled, ...(end.back.length ? [[pulled.at(-1), ...end.back]] : [])].filter(leg => leg.length > 1);
    if (!legs.length) return [[q.from, q.to]]; // it stands there
    if (!isClear(legs)) continue;
    if (!isMeeting(legs, q.towed)) return legs;
    if ((met += 1) >= MEETINGS) return null;
  }
  return null;
}

/** By the search; what is left at its end, less than a cell, is spread over the way. */
function searchedWay(q) {
  if (q.towed.length) return null;
  const isClear = clearBetween(q), steps = search(q);
  return steps && (smoothed(q, steps, isClear) ?? smoothed(q, search(q, isClear), isClear)); // to look at every half metre of all ways takes a second: only where the first one comes too near
}

function smoothed(q, steps, isClear) {
  if (!steps || steps.length < 2) return steps && [[q.from, q.to]];
  const end = steps.at(-1).p, off = { f: q.to.f - end.f, r: q.to.r - end.r, h: turn(end.h, q.to.h) }, last = steps.length - 1;
  const at = steps.map(({ p }, i) => ({ f: p.f + off.f * i / last, r: p.r + off.r * i / last, h: p.h + off.h * i / last }));
  const legs = [], isRoom = roomFor(q);
  for (let i = 1; i <= last; i += 1) {
    if (i === 1 || steps[i].way !== steps[i - 1].way) legs.push({ isPushed: steps[i].way < 0, places: [at[i - 1]] });
    legs.at(-1).places.push(at[i]);
  }
  const ways = [legs.map(({ isPushed, places }) => straighten(places, isPushed, isRoom)), legs.map(({ places }) => places)];
  return ways.find(isClear) ?? null;
}

function findWay(asked) {
  const q = { towed: [], ...asked };
  if (q.others.some(o => G.gap(o, q.to) < TAKEN_M)) return null; // somebody stands there
  const legs = crewsWay(q) ?? (q.isQuick ? null : searchedWay(q)), cm = (v) => Math.round(v * 100) / 100;
  return legs && legs.map(leg => leg.map(p => ({ f: cm(p.f), r: cm(p.r), h: cm(mod(p.h)) })));
}

const lengthOf = (legs) => legs.reduce((sum, leg) => sum + G.lengthOf(leg), 0);
const towedMs = (legs) => lengthOf(legs) / FAST_MS * 1000 + legs.length * STOP_MS;

/** The one a jet is towed over; stored before there were ways: straight there. */
const wayOf = (jet) => jet.way ?? [[jet.at, jet.to]];
/** How far along after so long. */
const alongAfter = (legs, ms) => Math.min(lengthOf(legs), lengthOf(legs) * ms / Math.max(1, towedMs(legs)));

function along(legs, metres) {
  let left = metres;
  for (const leg of legs) for (let i = 1; i < leg.length; i += 1) {
    const [p, q] = [leg[i - 1], leg[i]], long = G.gap(p, q);
    if (left <= long && long > 0) { const k = left / long; return { f: p.f + (q.f - p.f) * k, r: p.r + (q.r - p.r) * k, h: ((p.h + turn(p.h, q.h) * k) % 360 + 360) % 360 }; }
    left -= long;
  }
  return { ...legs.at(-1).at(-1) };
}

module.exports = { FAST_MS, findWay, wayOf, lengthOf, towedMs, alongAfter, along };
