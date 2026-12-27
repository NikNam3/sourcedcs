'use strict';

// A published approach (the SOT's approaches.published, docs/adr/0216) as an aircraft flies it to one runway end: the record's
// places measured from the threshold along the final course. Pure.
//   Procedure { end, type, navaid, courseTrue, starts, final, faf, fafNm, missedNm, threshold, thresholdFt, descent, hasGlideslope, missed }
//     courseTrue   from the first fix to the threshold, at the threshold: what is flown. The printed course is magnetic
//     starts       the record's, each hold with its courses true; final   its fixes, each with `nm` to the threshold
//     missedNm     the missed approach point's distance; descent   the glidepath, 3 degrees over 50 ft where none is published
//     hasGlideslope   an ILS: past the final approach fix its glideslope alone counts, the step-downs are the localizer's
// The SOT knows no runway, so here is the check that a record leads to its own.

const { haversineM, bearingDeg } = require('../geo.js');

const M_PER_NM = 1852;
const RAD = Math.PI / 180;
const MOST_TURN_DEG = 30;      // off the runway heading: more is no straight-in approach
const MOST_BESIDE_NM = 0.3;    // of the threshold, at the threshold
const STANDARD_DESCENT = Object.freeze({ angleDeg: 3, tchFt: 50 });

const norm = (deg) => ((deg % 360) + 360) % 360;
/** Signed turn from `a` to `b`, [-180, 180). */
const turnTo = (a, b) => norm(b - a + 180) - 180;
const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;
const bearing = (a, b) => bearingDeg(a.lat, a.lon, b.lat, b.lon);

/**
 * Where `at` is to a line that leads to `to` on `courseTrue`: NM still to fly to `to`, and NM to the right of the line.
 * @returns {{ alongNm: number, rightNm: number }}
 */
function onLine(at, to, courseTrue) {
  const off = (bearing(to, at) - courseTrue) * RAD;
  const nm = nmBetween(at, to);
  return { alongNm: -nm * Math.cos(off), rightNm: nm * Math.sin(off) };
}

/** A hold of a record at `place`, as fly.js flies one. */
const holdAt = (place, hold, variation) => hold && { fix: place.fix, lat: place.lat, lon: place.lon,
  outboundTrue: norm(hold.course + variation + 180), legNm: hold.legNm, legMin: null, turns: hold.turns };

/**
 * @param {object} record sot/src/domains/approaches/validate.ts's Approach
 * @param {{ threshold: { lat, lon }, headingTrue: number }} geometry the runway end's (facility/directory.js endGeometry)
 * @param {{ end: string, type: string }} what `type` the approach cleared: LOC flies an ILS chart without its glideslope
 * @returns {object|{ problem: string }} a Procedure, or why the record does not lead to the runway end
 */
function procedureFrom(record, { threshold, headingTrue }, { end, type }) {
  const { navaid, course, starts, final, faf, missedAt, descent, thresholdFt, missed } = record;
  const [first] = final;
  const courseTrue = norm(bearing(missedAt, first) + 180);
  const off = Math.abs(turnTo(headingTrue, courseTrue));
  if (off > MOST_TURN_DEG) return { problem: `its final course is ${off.toFixed(0)} degrees off the runway` };
  const beside = Math.abs(onLine(first, threshold, courseTrue).rightNm);
  if (beside > MOST_BESIDE_NM) return { problem: `its final course is ${beside.toFixed(1)} NM beside the runway` };
  const nmOf = (place) => onLine(place, threshold, courseTrue).alongNm;
  const variation = turnTo(course, courseTrue);
  const fixes = final.map(f => ({ ...f, nm: nmOf(f) }));
  return {
    end, type, navaid, faf, courseTrue, threshold, thresholdFt,
    starts: starts.map(s => ({ ...s, hold: holdAt(s, s.hold, variation) })),
    final: fixes,
    fafNm: fixes.find(f => f.fix === faf).nm,
    missedNm: nmOf(missedAt),
    descent: descent ?? STANDARD_DESCENT,
    hasGlideslope: type === 'ILS',
    missed: { ...missed, hold: holdAt(missed, missed.hold, variation) },
  };
}

module.exports = { procedureFrom, onLine, turnTo, nmBetween, bearing, norm };
