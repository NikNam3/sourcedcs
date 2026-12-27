'use strict';

// The approach and the departure path near a carrier, which no escort crosses while the deck is open (state page S3 and its
// rule). Pure. Two strips from the ship: astern along the final bearing, which the landing area's angle turns away from her
// wake, and ahead along her course.

const { planeAt } = require('./plane.js');
const { SHIP } = require('./tuning.js');
const { RAD } = require('./track.js');

const SHIP_XY = Object.freeze({ x: 0, y: 0 });
const out = (deg) => ({ x: SHIP.fairwayNm * Math.sin(deg * RAD), y: SHIP.fairwayNm * Math.cos(deg * RAD) });
const pathsOf = (guide, deckDeg) => [out(guide.courseDeg), out(guide.courseDeg - deckDeg + 180)];

function toSegment(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

const side = (p, a, b) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
const meet = (a, b, c, d) => side(a, c, d) * side(b, c, d) < 0 && side(c, a, b) * side(d, a, b) < 0;

/** Is a place on one of the paths? @param {{ lat, lon, courseDeg }} guide the carrier */
const isInFairway = (guide, deckDeg, place) => pathsOf(guide, deckDeg)
  .some(end => toSegment(planeAt(guide).toXY(place), SHIP_XY, end) < SHIP.fairwayHalfNm);

/** Does the way from one place to another, as seen from the moving carrier, touch one of the paths? */
function crossesFairway(guide, deckDeg, from, to) {
  const [a, b] = [from, to].map(planeAt(guide).toXY);
  return pathsOf(guide, deckDeg).some(end => meet(a, b, SHIP_XY, end)
    || Math.min(toSegment(a, SHIP_XY, end), toSegment(b, SHIP_XY, end), toSegment(SHIP_XY, a, b), toSegment(end, a, b)) < SHIP.fairwayHalfNm);
}

module.exports = { isInFairway, crossesFairway };
