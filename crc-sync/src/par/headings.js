'use strict';

// The needed and the current heading on a PAR final (docs/adr/0139, decisions H164 FT-Q5; docs/adr/0190): the heading that
// holds the final approach course in the field's wind, and the aircraft's own, both magnetic as the controller says them
// (7110.65 5-12-4: course guidance, "TURN LEFT HEADING (degrees)"). Pure.
//
// DCS gives heading and ground track GRID; the course and the wind are TRUE. A grid direction becomes true by the grid
// convergence at the aircraft (`convergenceAt`, ADR 0085), and every true one magnetic by the variation at the threshold
// (`variationAt`, H15: the one variation every PAR bearing uses). The wind is the field's (`fieldWindOf`, the seam the
// weather branch fills, V26-PLAN-PAR §4.9); without it the needed heading is null and the panel shows "—".

const KT_PER_MS = 1.943844;
const RAD = Math.PI / 180;
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const norm = (d) => ((d % 360) + 360) % 360;
const whole = (d) => (fin(d) ? (Math.round(norm(d)) % 360) || 360 : null);

/** The keys of `headings`, in wire order. */
const HEADINGS_KEYS = Object.freeze(['needed', 'current', 'windFromMagnetic', 'windKt']);
const NONE = Object.freeze({ needed: null, current: null, windFromMagnetic: null, windKt: null });

/**
 * The heading that holds a course in a wind: the course plus the wind correction angle, asin(wind x sin(wind from -
 * course) / TAS). The TAS is the aircraft's air vector, its ground vector less the wind (DCS gives the ground vector). All
 * TRUE, degrees and knots.
 * @param {object} i { courseTrueDeg, windFromTrueDeg, windKt, trackTrueDeg, gsKt }
 * @returns {{headingTrueDeg:number, wcaDeg:number, tasKt:number}|null} null when a figure is missing or the wind is
 *   stronger across the course than the aircraft is fast
 */
function neededHeading({ courseTrueDeg, windFromTrueDeg, windKt, trackTrueDeg, gsKt } = {}) {
  if (![courseTrueDeg, windFromTrueDeg, windKt, trackTrueDeg, gsKt].every(fin)) return null;
  const toward = (windFromTrueDeg + 180) * RAD;
  const ax = gsKt * Math.sin(trackTrueDeg * RAD) - windKt * Math.sin(toward);
  const ay = gsKt * Math.cos(trackTrueDeg * RAD) - windKt * Math.cos(toward);
  const tasKt = Math.hypot(ax, ay);
  if (!(tasKt > 0)) return null;
  const s = (windKt * Math.sin((windFromTrueDeg - courseTrueDeg) * RAD)) / tasKt;
  if (Math.abs(s) > 1) return null;
  const wcaDeg = Math.asin(s) / RAD;
  return { headingTrueDeg: norm(courseTrueDeg + wcaDeg), wcaDeg, tasKt };
}

/**
 * @param {object} q
 * @param {{ courseTrueDeg, refLat, refLon }} q.ref the approach's geometry (approach.js `ref`)
 * @param {object|null} q.track the DCS track: lat, lon, heading and course (grid degrees), groundSpeed (m/s)
 * @param {{ fromTrueDeg: number, speedKt: number }|null} q.wind the field's wind
 * @param {(lat, lon) => number|null} q.variationAt  @param {(lat, lon) => number|null} q.convergenceAt
 * @returns {object} HEADINGS_KEYS, whole degrees 1..360 and whole knots, null where unknown
 */
function headingsOf({ ref, track, wind, variationAt, convergenceAt }) {
  if (!ref || !track || !fin(track.lat) || !fin(track.lon)) return { ...NONE };
  const v = variationAt(ref.refLat, ref.refLon);
  const gamma = convergenceAt(track.lat, track.lon);
  const toMag = (t) => (fin(t) && fin(v) ? t - v : null);
  const gridToTrue = (g) => (fin(g) && fin(gamma) ? g + gamma : null);
  const windFrom = fin(wind?.fromTrueDeg) ? wind.fromTrueDeg : null;
  const windKt = fin(wind?.speedKt) ? wind.speedKt : null;
  const need = neededHeading({
    courseTrueDeg: ref.courseTrueDeg, windFromTrueDeg: windKt === 0 ? windFrom ?? 0 : windFrom, windKt, // calm: no direction needed
    trackTrueDeg: gridToTrue(track.course), gsKt: fin(track.groundSpeed) ? track.groundSpeed * KT_PER_MS : null,
  });
  return {
    needed: need ? whole(toMag(need.headingTrueDeg)) : null,
    current: whole(toMag(gridToTrue(track.heading))),
    windFromMagnetic: whole(toMag(windFrom)),
    windKt: windKt === null ? null : Math.round(windKt),
  };
}

module.exports = { HEADINGS_KEYS, neededHeading, headingsOf };
