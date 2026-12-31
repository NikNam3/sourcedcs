'use strict';

// Questions about a point of a flight deck (plans/*.js: metres `f` ahead and `r` right of the ship's middle, `h` degrees from the bow). Pure.
//   placeAt(plan, name)      a parking place as { f, r, h }, or null
//   nameAt(plan, p)          the place within reach of p, or null · spotAt(plan, p) DCS's number there, or null
//   isOnDeck · isInLandingArea (any part of a jet there)
//   toEdge(outline, p)       metres to it · gap(p, q)  metres between two · lengthOf(points)

const rad = (deg) => deg * Math.PI / 180;
const REACH_M = 5;
const HALF_JET_M = 8;

const at = ([f, r, h]) => ({ f, r, h });
const gap = (p, q) => Math.sqrt((p.f - q.f) ** 2 + (p.r - q.r) ** 2);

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

function isInLandingArea({ landingArea: a }, p) {
  const middle = a.r - (p.f - a.f) * Math.tan(rad(a.deg)), nose = HALF_JET_M * Math.sin(rad(p.h ?? 0));
  return p.f < a.untilF && [-nose, 0, nose].some(n => Math.abs(p.r + n - middle) < a.halfWidth);
}

const lengthOf = (way) => way.slice(1).reduce((sum, q, i) => sum + gap(way[i], q), 0);

module.exports = { placeAt, nameAt, spotAt, isInside, toEdge, isOnDeck, isInLandingArea, gap, lengthOf };
