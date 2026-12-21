'use strict';

// The approach path monitor (STATE-MODEL-PLAN-S4-ALERTS Task 16; STARS MSAW's APM, JO 7110.65 5-15-6): on final to an
// end with a published glidepath (facility file `ends[E].glidepath { angleDeg, tchFt }`: the ILS, never the VGSI;
// LTAG's charts say "VGSI and descent angles not coincident"), from the FAF (`fafNm`, else config.fromNm) in to
// config.toNm, the angle the target is seen at from the glidepath's origin (the threshold, TCH above it) more than
// config.belowDeg under the glidepath's angle. Pure: `heightFt` is the Mode C above the threshold's DCS elevation.
//
// The numbers are SOURCE-DEFINED and must let a jet aiming at the threshold pass: it flies the glidepath shifted TCH
// (50 ft) down, ~0.5° low at 1 NM and ~0.9° at 0.5 NM, so toNm is at least APPROACH_PATH.minToNm (1 NM) and belowDeg
// well beyond 0.4° (never PAR's 0.5° lower safe limit, a different job).

const FT_PER_NM = 6076.12;
const DEG = 180 / Math.PI;
const APPROACH_PATH = Object.freeze({ minToNm: 1 });

/**
 * @param {{ finalNm: number, fafNm: number|null, heightFt: number, glidepath: {angleDeg, tchFt}|null }} q
 * @param {{ fromNm: number, toNm: number, belowDeg: number }} cfg alerting.json approachPath
 * @returns {{ belowDeg: number }|null}
 */
function approachPathOf({ finalNm, fafNm, heightFt, glidepath }, cfg) {
  if (!glidepath || !Number.isFinite(finalNm) || !Number.isFinite(heightFt)) return null;
  const from = Number.isFinite(fafNm) ? fafNm : cfg.fromNm;
  if (finalNm > from || finalNm < Math.max(cfg.toNm, APPROACH_PATH.minToNm)) return null;
  const seenDeg = Math.atan2(heightFt - glidepath.tchFt, finalNm * FT_PER_NM) * DEG;
  const below = glidepath.angleDeg - seenDeg;
  return below > cfg.belowDeg ? { belowDeg: Math.round(below * 100) / 100 } : null;
}

module.exports = { approachPathOf, APPROACH_PATH };
