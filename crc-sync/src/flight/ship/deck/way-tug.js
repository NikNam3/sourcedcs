'use strict';

// The tug as a part of the jet it tows: where it is follows from how the jet turns, so it is one fixed shape for each turning circle. Pure.
//   tugAt(type, p)               the tug's middle and heading for a jet at p { f, r, h, k }, k = 1 / radius, to the right more than 0, 0 straight
//   tugRoom({ plan, type, others, squares, by })   (p) => whether it has its room there; a place without `k` is not looked at: on a straight the jet itself comes by there
// The nose wheel points along its own circle, the bar with it, and the tug drives on a circle round the same middle, ahead or back.

const { onBar } = require('./crew-near.js');
const { trueFrom } = require('./outline.js');
const G = require('./geometry.js');

const WHEEL_M = 5.5, HALF_M = 0.75, ROUND_M = 1.17, FROM_JET_M = 0.5, FROM_EDGE_M = 1.5; // two circles, so far before and behind its middle and so wide, cover it
const rad = (d) => d * Math.PI / 180;

/** For a type and a turning circle: the tug's middle, seen from the jet's, how it is turned, and its two circles. */
const shapes = new Map();
function shapeOf(type, k) {
  let its = shapes.get(type); if (!its) shapes.set(type, its = new Map());
  let s = its.get(k); if (s) return s;
  const long = onBar({ type, f: 0, r: 0, h: 0 }, 0).f - WHEEL_M, bar = Math.atan(WHEEL_M * k), turned = bar + Math.atan(long * Math.sin(bar) / WHEEL_M), x = WHEEL_M + long * Math.cos(bar), y = long * Math.sin(bar), c = HALF_M * Math.cos(turned), d = HALF_M * Math.sin(turned);
  s = { x, y, deg: turned * 180 / Math.PI, circles: [[x + c, y + d], [x - c, y - d]] }; if (its.size < 500) its.set(k, s); return s;
}
function tugAt(type, p) { const { x, y, deg } = shapeOf(type, p.k ?? 0), c = Math.cos(rad(p.h)), s = Math.sin(rad(p.h)); return { f: p.f + x * c - y * s, r: p.r + x * s + y * c, h: p.h + deg }; }

// the deck by half a metre, the same for every tow
const decks = new WeakMap(), SIDE = 1024, OFF = 512;
function isDeck(plan, f, r) {
  let m = decks.get(plan); if (!m) decks.set(plan, m = new Uint8Array(SIDE * SIDE)); const a = Math.round(f * 2), b = Math.round(r * 2), n = (a + OFF) * SIDE + b + OFF;
  if (!m[n]) { const p = { f: a / 2, r: b / 2 }; m[n] = G.isInside(plan.hull, p) && G.toEdge(plan.hull, p) > FROM_EDGE_M && !G.isInside(plan.island, p) && G.toEdge(plan.island, p) > FROM_EDGE_M ? 1 : 2; }
  return m[n] === 1;
}

function tugRoom({ plan, type, others, squares, by }) {
  const least = FROM_JET_M + ROUND_M;
  return (p) => {
    if (p.k === undefined) return true;
    const { x, y, circles } = shapeOf(type, p.k), c = Math.cos(rad(p.h)), s = Math.sin(rad(p.h)); if (!isDeck(plan, p.f + x * c - y * s, p.r + x * s + y * c)) return false;
    for (const [u, v] of circles) {
      const f = p.f + u * c - v * s, r = p.r + u * s + v * c; if (squares && !squares.hasPilots && squares.isPointFar(f, r, least)) continue;
      const o = others.find(z => Math.abs(z.f - f) < 13 && Math.abs(z.r - r) < 13 && trueFrom(z, { f, r }, least) < least); if (o) { by?.add(o); return false; }
    }
    return true;
  };
}

/** How it turns between two places, `k` as above; null: too near to each other to tell. */
function turningOf(a, b) {
  const by = ((b.h - a.h) % 360 + 540) % 360 - 180, m = G.gap(a, b), h = rad(a.h + by / 2); if (m < 0.05) return null;
  return Math.max(-1 / 7, Math.min(1 / 7, rad(by) / m * ((b.f - a.f) * Math.cos(h) + (b.r - a.r) * Math.sin(h) < 0 ? -1 : 1)));
}

const SWING_M = 5, HARDEST = 1 / 7;
/** So many metres the tug needs from one side of the nose to the other, between a turn `a` and a turn `b` (1 / radius): SWING_M from the hardest one way to the hardest the other way. */
const swingM = (a, b) => (a * b < 0 ? SWING_M * (Math.abs(a) + Math.abs(b)) / (2 * HARDEST) : 0);
/** Whether it has them all along each leg; where the tow stands it drives round the nose. */
function isSteady(legs) {
  return legs.every((leg) => { let last = 0, m = 0; for (let i = 1; i < leg.length; i += 1) { const long = G.gap(leg[i - 1], leg[i]), k = turningOf(leg[i - 1], leg[i]) ?? 0; if (Math.abs(k) < 1 / 60) { m += long; continue; } if (last && swingM(last, k) > m + 0.1) return false; last = k; m = 0; } return true; });
}
/** The first turn of a leg: { k, m: metres to it }, or null: it goes straight. */
function bentIn(leg) { let m = 0; for (let i = 1; i < leg.length; i += 1) { const k = turningOf(leg[i - 1], leg[i]) ?? 0; if (Math.abs(k) >= 1 / 60) return { k, m }; m += G.gap(leg[i - 1], leg[i]); } return null; }
/** How the tug is turned where one piece hands over to the next: the turn nearest to that place, on the way there (`legs`' end) or, isAfter, behind it (their beginning), and the metres from it. A stop frees it. */
const bentAt = (legs, isAfter = false) => { const leg = isAfter ? legs[0] : legs.at(-1); return leg ? bentIn(isAfter ? leg : leg.slice().reverse()) : null; };
/** Whether the metres between those two do. */
const isSwung = (a, b, m) => !a || !b || swingM(a.k, b.k) <= a.m + m + b.m + 0.1;

/** Halfway from how it is turned (`a`) to how it will be (`b`, 1 / radius both), where the jet begins or ends a turn or stands: it sweeps past who stands beside (the human, 2026-12-31: the middle is enough). */
const isSwept = (isTug, p, a, b) => Math.abs(a - b) < 1 / 60 || isTug({ ...p, k: (a + b) / 2 });

module.exports = { isSwept, tugAt, tugRoom, turningOf, swingM, isSteady, bentIn, bentAt, isSwung };
