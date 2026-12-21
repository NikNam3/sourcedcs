'use strict';

// The general terrain monitor (STATE-MODEL-PLAN-S4-ALERTS Task 15; STARS MSAW's general terrain monitor, P/CG LOW
// ALTITUDE ALERT, JO 7110.65 2-1-6, 5-15-6): a target whose Mode C, now or at each stepSec of the next lookAheadSec
// (straight ahead at its course, ground speed and vertical speed), is below the floor there. The floor is the highest
// DCS terrain (ADR 0133's cache) at the point and on two rings of eight within radiusNm, plus marginFt: we have no
// MVA charts and no obstacle file, so all three numbers are SOURCE-DEFINED. Unknown terrain is no floor (never a
// guess). Pure: `elevationAt(lon, lat)` is the terrain store's.

const { projectPos } = require('../terrain.js');

const M_PER_FT = 0.3048;
const M_PER_NM = 1852;
const MS_PER_KT = M_PER_NM / 3600;
const RINGS = [0.5, 1];
const SPOKES = 8;

/** @returns {number|null} feet MSL */
function floorFt(elevationAt, lat, lon, cfg) {
  const pts = [[lat, lon]];
  for (const f of RINGS) for (let i = 0; i < SPOKES; i++) pts.push(projectPos(lat, lon, (360 * i) / SPOKES, f * cfg.radiusNm * M_PER_NM));
  let top = null;
  for (const [la, lo] of pts) {
    const h = elevationAt(lo, la);
    if (Number.isFinite(h) && (top === null || h > top)) top = h;
  }
  return top === null ? null : top / M_PER_FT + cfg.marginFt;
}

/**
 * @param {{ lat, lon, courseTrue, groundSpeedKt, airborne }} t alerts/target.js
 * @param {number|null} modeCFt
 * @param {number|null} verticalFpm
 * @returns {{ predicted: boolean, altFt: number, floorFt: number }|null} the first point below its floor
 */
function lowAltitudeOf(t, modeCFt, verticalFpm, elevationAt, cfg) {
  if (t.airborne === false || !Number.isFinite(modeCFt)) return null;
  const gsMs = Number.isFinite(t.groundSpeedKt) && Number.isFinite(t.courseTrue) ? t.groundSpeedKt * MS_PER_KT : 0;
  const fpm = Number.isFinite(verticalFpm) ? verticalFpm : 0;
  for (let s = 0; s <= cfg.lookAheadSec; s += cfg.stepSec) {
    const [lat, lon] = s === 0 || gsMs === 0 ? [t.lat, t.lon] : projectPos(t.lat, t.lon, t.courseTrue, gsMs * s);
    const altFt = modeCFt + (fpm * s) / 60;
    const floor = floorFt(elevationAt, lat, lon, cfg);
    if (floor !== null && altFt < floor) return { predicted: s > 0, altFt: Math.round(altFt), floorFt: Math.round(floor) };
  }
  return null;
}

module.exports = { lowAltitudeOf, floorFt };
