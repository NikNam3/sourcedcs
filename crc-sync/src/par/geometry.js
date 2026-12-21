'use strict';

// The PAR's measurement (docs/adr/0112, 0190): what a precision approach radar tells the final controller about an
// aircraft on its final. Pure: no clock, no store. src/par/sampler.js feeds it the approach's geometry and the aircraft's
// position each tick and keeps the history.
//
// The geometry of one approach is a REFERENCE POINT and a course: the landing threshold of a runway end with a PAR
// (facility file `ends[E].par`, src/par/approach.js). Range is measured ALONG the final approach course from that point
// (positive on the approach side), height above the touchdown zone elevation (TDZE), and the glidepath passes over the
// reference point at the threshold crossing height (TCH) at the glidepath angle (GPA): `gpHeight(r) = TCH + r * tan(GPA)`,
// as 7110.65 5-12 speaks ("(number of miles) MILES FROM TOUCHDOWN", above/below glidepath, left/right of course).
//
// Every number is exact (to 1 ft, 0.01 NM, 0.01 degree): the PAR measures height itself. The 100 ft rounding the radar
// picture applies (presentation.js) is a property of SSR Mode C, not of a PAR. Distances and bearings are nav.js's (the
// sphere geo.js measures with), so the PAR and the track view agree.

const { distanceM, bearingDeg } = require('../flight-runtime/nav.js');

const FT_PER_M = 3.28084;
const FT_PER_NM = 6076.12;
const M_PER_NM = 1852;
const KT_PER_MS = 1.943844;
const FPM_PER_MS = 196.8504;
const EARTH_R_M = 6371000; // geo.js haversineM's, so offsetPoint and distanceM are one sphere
const RAD = Math.PI / 180;

/** The keys of `plot` (and of each `trail` entry, which has no gsKt / vsFpm), in wire order (tools/wire-surface.js). */
const PLOT_KEYS = Object.freeze(['rangeNm', 'heightFt', 'elevDeg', 'elevDevDeg', 'elevDevFt', 'azDeg', 'azDevFt', 'gsKt', 'vsFpm']);
const TRAIL_KEYS = Object.freeze(['rangeNm', 'heightFt', 'elevDeg', 'elevDevDeg', 'elevDevFt', 'azDeg', 'azDevFt']);
/** The elevation part of a plot: gone while the elevation is INOP (5-12-10). */
const ELEVATION_KEYS = Object.freeze(['heightFt', 'elevDeg', 'elevDevDeg', 'elevDevFt']);

const _fin = (v) => typeof v === 'number' && Number.isFinite(v);
const _r = (v, step) => (_fin(v) ? Math.round(v / step) * step + 0 : null); // + 0: never -0 on the wire
const _r2 = (v) => (_fin(v) ? Math.round(v * 100) / 100 + 0 : null);
const _r0 = (v) => (_fin(v) ? Math.round(v) + 0 : null);

/** A point `distM` metres from (lat, lon) on true bearing `brgDeg` (great circle; exact enough for a few hundred metres or 20 NM). */
function offsetPoint(lat, lon, brgDeg, distM) {
  const la = lat * RAD, lo = lon * RAD, b = brgDeg * RAD, dr = distM / EARTH_R_M;
  const la2 = Math.asin(Math.sin(la) * Math.cos(dr) + Math.cos(la) * Math.sin(dr) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(dr) * Math.cos(la), Math.cos(dr) - Math.sin(la) * Math.sin(la2));
  return { lat: la2 / RAD, lon: lo2 / RAD };
}

/**
 * East/north metres of `p` from `ref` on the azimuthal equidistant projection centred on `ref`: the great-circle distance
 * along the initial bearing from `ref`. A radar measures range and angle from where it stands, and this is that, exactly.
 */
function enuM(ref, p) {
  const d = distanceM(ref, p);
  const brg = bearingDeg(ref, p) * RAD;
  return { e: d * Math.sin(brg), n: d * Math.cos(brg) };
}

/**
 * One measurement of an aircraft against one approach.
 * @param {object} g geometry { refLat, refLon, courseTrueDeg|null, tdzeFt|null, tchFt, gpaDeg }
 * @param {object} p the aircraft { lat, lon, altFt (true MSL, exact), gsMs?, vsMs? }
 * @returns {object} a `plot` (PLOT_KEYS). With no course, range is the straight-line distance and the azimuth is null;
 *   with no TDZE, the height and every elevation figure are null. Past the reference point (range <= 0) there is no
 *   angle, only feet.
 */
function measure(g, p) {
  const v = enuM({ lat: g.refLat, lon: g.refLon }, p);
  let alongM, crossM = null;
  if (_fin(g.courseTrueDeg)) {
    const c = g.courseTrueDeg * RAD;
    // The aircraft flies the course TOWARDS the reference point, so it is on the approach side when its offset points
    // against the course. Right of course (as the pilot sees it) is the course + 90 direction.
    alongM = -(v.e * Math.sin(c) + v.n * Math.cos(c));
    crossM = v.e * Math.cos(c) - v.n * Math.sin(c);
  } else {
    alongM = Math.hypot(v.e, v.n);
  }
  const alongFt = alongM * FT_PER_M;
  const heightFt = _fin(g.tdzeFt) && _fin(p.altFt) ? p.altFt - g.tdzeFt : null;
  const ahead = alongFt > 0;
  let elevDeg = null, elevDevDeg = null, elevDevFt = null;
  if (heightFt !== null) {
    if (ahead) {
      elevDeg = Math.atan2(heightFt - g.tchFt, alongFt) / RAD;
      elevDevDeg = elevDeg - g.gpaDeg;
      elevDevFt = heightFt - (g.tchFt + alongFt * Math.tan(g.gpaDeg * RAD));
    } else {
      elevDevFt = heightFt - g.tchFt; // over or past the threshold: against the crossing height
    }
  }
  const crossFt = crossM === null ? null : crossM * FT_PER_M;
  const azDeg = crossFt !== null && ahead ? Math.atan2(crossFt, alongFt) / RAD : null;
  return {
    rangeNm: _r2(alongM / M_PER_NM),
    heightFt: _r0(heightFt),
    elevDeg: _r2(elevDeg),
    elevDevDeg: _r2(elevDevDeg),
    elevDevFt: _r0(elevDevFt),
    azDeg: _r2(azDeg),
    azDevFt: _r0(crossFt),
    gsKt: _fin(p.gsMs) ? Math.round(p.gsMs * KT_PER_MS) : null,
    vsFpm: _fin(p.vsMs) ? _r(p.vsMs * FPM_PER_MS, 10) : null,
  };
}

/**
 * Is the aircraft inside the PAR's coverage volume? The antenna is modelled at TDZE, `apexBeyondNm` beyond the reference
 * point along the course (a PAR sits beside the touchdown zone, not on the threshold), and covers out to `rangeNm`,
 * `azimuthHalfDeg` either side of the course and `elevationMinDeg` to `elevationMaxDeg` (src/par/tuning.js).
 * With no course the azimuth limit is not applied; with no height the elevation limit is not.
 */
function inCoverage(g, p, cov) {
  const v = enuM({ lat: g.refLat, lon: g.refLon }, p);
  const apexFt = cov.apexBeyondNm * FT_PER_NM;
  let alongFt, crossFt = 0;
  if (_fin(g.courseTrueDeg)) {
    const c = g.courseTrueDeg * RAD;
    alongFt = -(v.e * Math.sin(c) + v.n * Math.cos(c)) * FT_PER_M + apexFt;
    crossFt = (v.e * Math.cos(c) - v.n * Math.sin(c)) * FT_PER_M;
  } else {
    alongFt = Math.hypot(v.e, v.n) * FT_PER_M + apexFt;
  }
  if (!(alongFt > 0) || Math.hypot(alongFt, crossFt) > (cov.rangeNm + cov.apexBeyondNm) * FT_PER_NM) return false;
  if (_fin(g.courseTrueDeg) && Math.abs(Math.atan2(crossFt, alongFt) / RAD) > cov.azimuthHalfDeg) return false;
  if (_fin(g.tdzeFt) && _fin(p.altFt)) {
    const el = Math.atan2(p.altFt - g.tdzeFt, alongFt) / RAD;
    if (el < cov.elevationMinDeg || el > cov.elevationMaxDeg) return false;
  }
  return true;
}

/**
 * The range from touchdown (NM, along the course) at which the glidepath reaches decision altitude: inside it no tolerance
 * applies (decisions H116, the pilot decides). 0 when the approach has no DH or angle. The client's par-model.js
 * `rangeAtDaNm` is the same formula.
 */
function rangeAtDaNm({ dhFt, tchFt, gpaDeg } = {}) {
  if (!_fin(dhFt) || !_fin(gpaDeg) || gpaDeg <= 0) return 0;
  const tch = _fin(tchFt) ? tchFt : 0;
  return Math.max(0, (dhFt - tch) / (FT_PER_NM * Math.tan(gpaDeg * RAD)));
}

/** A trail entry: the plot without the speeds. */
function trailEntry(plot) {
  const out = {};
  for (const k of TRAIL_KEYS) out[k] = plot[k];
  return out;
}

module.exports = {
  PLOT_KEYS, TRAIL_KEYS, ELEVATION_KEYS, FT_PER_M, FT_PER_NM, KT_PER_MS,
  offsetPoint, measure, inCoverage, trailEntry, rangeAtDaNm,
};
