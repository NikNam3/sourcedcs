'use strict';

// The runway end into the wind (7110.65 3-5-1 a; V26-PLAN-4A, ADR 0187): with 5 kt or more, the end most nearly
// aligned with the wind; under 5 kt, the calm-wind end the facility names, else the end most into the wind. Ends and
// wind are true (the end's surveyed headingTrue, never its magnetic number). Two ends equally aligned is no pick, never
// a first match. Pure.

const CALM_RUNWAY_KT = 5;
const TIE_DEG = 1e-6;

/** The angle between the wind and an end's heading, 0 to 180. */
function offWind(windFromTrue, headingTrue) {
  const d = Math.abs((((windFromTrue - headingTrue) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/**
 * @param {{ ends: Array<{ end: string, headingTrue: number }>, windFromTrue: number, speedKt: number,
 *   calmWindEnd: string|null }} i
 * @returns {string|null} the end, or null (no ends, or a tie)
 */
function endIntoWind({ ends, windFromTrue, speedKt, calmWindEnd }) {
  if (speedKt < CALM_RUNWAY_KT && calmWindEnd !== null && ends.some(e => e.end === calmWindEnd)) return calmWindEnd;
  const ranked = ends.map(e => ({ end: e.end, off: offWind(windFromTrue, e.headingTrue) })).sort((a, b) => a.off - b.off);
  if (ranked.length === 0) return null;
  if (ranked.length > 1 && ranked[1].off - ranked[0].off < TIE_DEG) return null;
  return ranked[0].end;
}

module.exports = { endIntoWind, CALM_RUNWAY_KT };
