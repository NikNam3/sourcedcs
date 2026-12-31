'use strict';

// How near a person or a tug may come to what is on a flight deck, and the places round a jet on its tow bar (docs/adr/0237). Pure. Nobody walks under a wing: DCS has no contact between them, it would go through him.
//   NEED_M { person, tug } · needOf(mover)   from the middle of one to an aircraft's true outline · apart(role, role)   from middle to middle of two
//   awayFrom(o, p)             metres from p to that aircraft, by its outline; a pilot's with its wings open
//   standingOn(deck)           what stands there · roomOnDeck(deck, p)  metres to spare for a person before the edge; below 0: too near, or off it
//   beside(jet, m, side)       a point m ahead of a jet and `side` right of its middle line · onBar(jet, deg)  the tug on its bar, turned so far to the side at the nose wheel
//   barAngle(at, type, tug) · tugAngle(deck, jet, others, has)   how the bar is turned with the tug there; the angle nearest to straight with room for it
//   hasTugRoom(deck, jet, others)   whether there is one
//   postsOf(jet, i, from)      where each of them goes along, the best first

const G = require('./geometry.js');
const { TYPES, typeOf } = require('./types.js');
const { hullOf } = require('./way-room.js');
const { fromOutline } = require('./outline.js');

const NEED_M = Object.freeze({ person: 0.6, cart: 1.2, tug: 1.9 });
const APART_M = Object.freeze({ person: 0.8, mixed: 2.3, tug: 4.2 }); // middle to middle: two people, one and a tug, two tugs
const NOSE_M = Object.freeze({ F14: 9.55, S3: 8.15, E2: 8.8, FA18: 8.55, H60: 6.3 }), BAR_M = 3.6;
const TUG_REACH_M = 28, CLEAR_OF_M = 15; // no part of an aircraft is as far from its middle as that

const WHEEL_M = 5.5;            // the nose wheel, where the bar holds it: the tug may stand to the side of it
const SIDEWAYS = Object.freeze([0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75]); // while it rolls, round what stands there
const HOOKED = Object.freeze([0, 15, -15, 30, -30]); // where a tow begins and ends: ahead of the nose, never beside it, from where it could only drag it round
const noseOf = (o) => NOSE_M[typed(o)];
const typed = (o) => (NOSE_M[o.type] ? o.type : 'FA18');
const isManned = (o) => o.unit !== undefined && o.unit !== null;
const awayFrom = (o, p) => (isManned(o) ? Math.min(...hullOf(o).map(c => G.gap(c, p) - c.reach)) : fromOutline(o, p));
const needOf = (m) => (m.role === 'TUG' ? NEED_M.tug : m.role === 'CART' ? NEED_M.cart : NEED_M.person);
const apart = (a, b) => (a === 'CART' || b === 'CART' ? (a === 'TUG' || b === 'TUG' ? 3.2 : a === b ? 2.6 : 1.6) : a === 'TUG' ? (b === 'TUG' ? APART_M.tug : APART_M.mixed) : b === 'TUG' ? APART_M.mixed : APART_M.person);

const standingOn = (deck) => [...Object.entries(deck.jets).filter(([, j]) => j.at && (j.state === 'STANDING' || j.state === 'RIDING')).map(([side, j]) => ({ ...j.at, type: j.type, side })),
  ...deck.units.map(u => ({ ...u, h: u.h ?? 0, type: typeOf(u.type) ?? 'F14' }))];
/** `m` metres ahead of a jet and `side` right of its middle line. */
const beside = ({ f, r, h }, m, side) => { const a = h * Math.PI / 180; return { f: f + m * Math.cos(a) - side * Math.sin(a), r: r + m * Math.sin(a) + side * Math.cos(a) }; };
/** The tug on its bar, turned `deg` to the side at the nose wheel. */
const onBar = (jet, deg) => { const w = beside(jet, WHEEL_M, 0), long = NOSE_M[typed(jet)] + BAR_M - WHEEL_M, a = (jet.h + deg) * Math.PI / 180; return { f: w.f + long * Math.cos(a), r: w.r + long * Math.sin(a) }; };

/** From an aircraft to a tug { f, r, h }, 3.0 by 1.8 m: two circles over its four corners. */
const TUG_HALF_M = 0.75, TUG_ROUND_M = 1.17, TUG_FROM_JET_M = 0.4; // a tug is two circles, so far from its middle and so wide; it keeps so far from a jet
const tugAway = (o, p) => { const a = p.h * Math.PI / 180, x = TUG_HALF_M * Math.cos(a), y = TUG_HALF_M * Math.sin(a); return Math.min(awayFrom(o, { f: p.f + x, r: p.r + y }), awayFrom(o, { f: p.f - x, r: p.r - y })) - TUG_ROUND_M; };
/** How the bar is turned with the tug there. */
function barAngle(at, type, tug) { const w = beside(at, WHEEL_M, 0), deg = Math.atan2(tug.r - w.r, tug.f - w.f) * 180 / Math.PI - at.h; return Math.max(-80, Math.min(80, ((deg + 540) % 360 + 360) % 360 - 180)); }
/** The angle nearest to straight with room for the tug, and among those as straight the nearest to the one it has. */
function tugAngle(deck, jet, others, has) {
  const isOpen = (deg) => { const p = onBar(jet, deg); return roomOnDeck(deck, p) >= NEED_M.tug - NEED_M.person && others.every(o => tugAway(o, { ...p, h: jet.h + deg }) >= 0.5); };
  return SIDEWAYS.filter(isOpen).sort((a, b) => Math.abs(a) - Math.abs(b) || Math.abs(a - has) - Math.abs(b - has))[0] ?? has;
}
/** Whether the tug has room at one of those angles, ahead of the nose unless told otherwise, by those that stand there and the edge. */
function hasTugRoom(deck, jet, others, angles = HOOKED) {
  let about = null; const { squares } = deck, isQuick = squares && !squares.hasPilots; // of these others (squares.js)
  const isClearOf = (p, h) => { about ??= others.filter(o => G.gap(o, jet) < TUG_REACH_M); return about.every(o => G.gap(o, p) > CLEAR_OF_M || tugAway(o, { ...p, h }) >= TUG_FROM_JET_M); };
  const isFar = (p, h) => { const x = TUG_HALF_M * Math.cos(h * Math.PI / 180), y = TUG_HALF_M * Math.sin(h * Math.PI / 180); return squares.isPointFar(p.f + x, p.r + y, TUG_FROM_JET_M + TUG_ROUND_M) && squares.isPointFar(p.f - x, p.r - y, TUG_FROM_JET_M + TUG_ROUND_M); };
  return angles.some((deg) => { const p = onBar(jet, deg); return ((isQuick && isFar(p, jet.h + deg)) || isClearOf(p, jet.h + deg)) && isTugOnDeck(deck.plan, p); });
}
const ON_DECK = new WeakMap(); // plan -> by half a metre whether a tug has room to the edge: asked for every step of every way
function isTugOnDeck(plan, p) {
  if (!ON_DECK.has(plan)) ON_DECK.set(plan, new Map());
  const f = Math.round(p.f * 2), r = Math.round(p.r * 2), key = f * 4096 + r, known = ON_DECK.get(plan);
  if (!known.has(key)) known.set(key, roomOnDeck({ plan }, { f: f / 2, r: r / 2 }) >= NEED_M.tug - NEED_M.person);
  return known.get(key);
}
const roomOnDeck = ({ plan }, p) => (G.isOnDeck(plan, p) ? Math.min(G.toEdge(plan.hull, p), G.toEdge(plan.island, p)) - 0.4 : -Math.min(G.toEdge(plan.hull, p), G.toEdge(plan.island, p)) - 0.4);
/** Where each of them goes along, the best first: the director ahead at the side he is on, a handler at each wing tip, or ahead of the wing or behind the tail where there is no room beside it. */
function postsOf(jet, i, from) {
  const nose = NOSE_M[typed(jet)], out = TYPES[typed(jet)].halfWidthM + 1.2, s = i === 1 ? -1 : 1;
  if (i > 0) return [[0, out], [-3, out], [3, out - 0.5], [5.5, 3.4], [nose - 1, 2.6], [-nose - 1.6, 1.8], [-nose - 1.6, 0], [-nose - 4, 1]].map(([m, r]) => beside(jet, m, r * s));
  return [[3, 4], [3, -4], [1, 5], [1, -5], [6, 1], [-3, 4], [-3, -4], [-6, 5], [-6, -5]].map(([m, r]) => beside(jet, nose + BAR_M + m, r)).map((p, n) => ({ p, by: Math.floor(n / 2) * 100 + G.gap(p, from) })).sort((a, b) => a.by - b.by).map(x => x.p);
}


module.exports = { NEED_M, BAR_M, SIDEWAYS, HOOKED, noseOf, needOf, apart, awayFrom, standingOn, roomOnDeck, beside, onBar, barAngle, tugAngle, hasTugRoom, postsOf };
