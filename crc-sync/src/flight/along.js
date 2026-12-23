'use strict';

// Points along a way flown: from a place on a course, over fixes, and straight on past the last one. The one walk of that
// kind: the next airspace on a course (receivers.js), on a route (src/automation/way-ahead.js) and the traffic's own routes
// (src/traffic/). Great circles; pure.

const { bearingDeg, haversineM, projectPos } = require('../geo.js');

const M_PER_NM = 1852;

/**
 * @param {{ lat, lon }} from
 * @param {Array<{ lat, lon }>} over the places flown over, in order
 * @param {number|null} [courseDeg] the course at `from`, flown with no place to fly over
 * @returns {Array<{ from, courseDeg, fromNm, toNm, to }>} a leg to each place, then the last one's course without an end
 *   (`to` null, `toNm` Infinity); no such leg when no course is known
 */
function legsOver(from, over, courseDeg = null) {
  const legs = [];
  let at = from;
  let nm = 0;
  let course = courseDeg;
  for (const to of over) {
    course = bearingDeg(at.lat, at.lon, to.lat, to.lon);
    const toNm = nm + haversineM(at.lat, at.lon, to.lat, to.lon) / M_PER_NM;
    legs.push({ from: at, courseDeg: course, fromNm: nm, toNm, to });
    at = to;
    nm = toNm;
  }
  if (Number.isFinite(course)) legs.push({ from: at, courseDeg: course, fromNm: nm, toNm: Infinity, to: null });
  return legs;
}

/** A point `{ lat, lon, nm }` every `stepNm` along `legs`, the first at `fromNm`, the last at `maxNm` or their end. */
function* pointsAlong(legs, stepNm, maxNm, fromNm = 0) {
  let i = 0;
  for (let nm = fromNm; nm <= maxNm; nm += stepNm) {
    while (i < legs.length && legs[i].toNm < nm) i += 1;
    if (i === legs.length) return;
    const { from, courseDeg, fromNm: startNm } = legs[i];
    const [lat, lon] = projectPos(from.lat, from.lon, courseDeg, (nm - startNm) * M_PER_NM);
    yield { lat, lon, nm };
  }
}

module.exports = { legsOver, pointsAlong };
