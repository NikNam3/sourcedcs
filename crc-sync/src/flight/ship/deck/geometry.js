'use strict';

// Questions about a point of a flight deck (plans/*.js: metres `f` ahead and `r` right of the ship's middle, `h` degrees from the bow). Pure.
//   placeAt(plan, name)      a parking place as { f, r, h }, or null
//   nameAt(plan, p)          the place within reach of p, or null · spotAt(plan, p) DCS's number there, or null
//   isOnDeck · isInLandingArea (nose, tail or wingtip inside the foul lines, its wings folded)
//   toEdge(outline, p)       metres to it · gap(p, q)  metres between two · lengthOf(points)

const { TYPES, typeOf } = require('./types.js');

const rad = (deg) => deg * Math.PI / 180;
const REACH_M = 5;
const TAIL_HALF_M = 2;

const at = ([f, r, h]) => ({ f, r, h });
const gap = (p, q) => Math.hypot(p.f - q.f, p.r - q.r);

const placeAt = (plan, name) => (Object.hasOwn(plan.places, name) ? at(plan.places[name]) : null);
const nameAt = (plan, p) => Object.keys(plan.places).find(k => gap(at(plan.places[k]), p) < REACH_M) ?? null;
const spotAt = (plan, p) => { const no = Object.keys(plan.spots).find(k => gap(at(plan.spots[k]), p) < REACH_M); return no === undefined ? null : Number(no); };

function isInside(outline, { f, r }) {
  let is = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [a, b] = outline[i], [x, y] = outline[j];
    if ((b > r) !== (y > r) && f < (x - a) * (r - b) / (y - b) + a) is = !is;
  }
  return is;
}

/** To the nearest point of an outline, from inside too; Infinity: it has none. */
const toEdge = (outline, p) => outline.reduce((least, [f, r], i) => {
  const [x, y] = outline[(i + 1) % outline.length], t = Math.min(1, Math.max(0, ((p.f - f) * (x - f) + (p.r - r) * (y - r)) / ((x - f) ** 2 + (y - r) ** 2)));
  return Math.min(least, Math.hypot(p.f - f - t * (x - f), p.r - r - t * (y - r)));
}, Infinity);

const isOnDeck = (plan, p) => isInside(plan.hull, p) && !isInside(plan.island, p);

/** Where a line [[along, right], …] is at `along`; beyond its ends it goes on as it ends. */
function lineAt(line, along) {
  const i = line.findIndex(([a]) => a >= along);
  if (i <= 0) return line.at(i)[1];
  const [a, c] = line[i - 1], [b, d] = line[i];
  return c + (d - c) * (along - a) / (b - a);
}

/** The furthest points of a jet: its nose, the corners of its tail and its wingtips. Without a heading, its wingtips whichever way it stands. */
function isInLandingArea({ landingArea: a }, p) {
  const cos = Math.cos(rad(a.deg)), sin = Math.sin(rad(a.deg)), its = TYPES[p.type] ?? TYPES[typeOf(p.type)] ?? TYPES.FA18, half = its.halfWidthM;
  const parts = p.h === undefined ? [[0, 0]] : [[its.noseM, 0], [-its.tailM, TAIL_HALF_M], [-its.tailM, -TAIL_HALF_M], [0, half], [0, -half]];
  const slack = p.h === undefined ? half : 0, h = rad(p.h ?? 0);
  return parts.some(([ahead, beside]) => {
    const f = p.f + ahead * Math.cos(h) - beside * Math.sin(h), r = p.r + ahead * Math.sin(h) + beside * Math.cos(h);
    const along = (f - a.f) * cos - (r - a.r) * sin, right = (f - a.f) * sin + (r - a.r) * cos;
    return f < a.untilF && right + slack > lineAt(a.foul.port, along) && right - slack < lineAt(a.foul.starboard, along);
  });
}

const lengthOf = (way) => way.slice(1).reduce((sum, q, i) => sum + gap(way[i], q), 0);

module.exports = { placeAt, nameAt, spotAt, isInside, toEdge, isOnDeck, isInLandingArea, gap, lengthOf };
