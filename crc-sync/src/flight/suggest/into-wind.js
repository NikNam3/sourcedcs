'use strict';

// The runway ends into the wind (7110.65 3-5-1 a; V26-PLAN-4A, ADR 0189, 0212): with 5 kt or more, the end most nearly
// aligned with the wind; under 5 kt, the calm-wind end the facility names, else the end most into the wind. Parallel
// runways are equally aligned, so all of them are answered (01L and 01R). Ends and wind are true (the end's surveyed
// headingTrue, never its magnetic number). Two directions equally aligned is no pick, never a first match. Pure.

const CALM_RUNWAY_KT = 5;
const TIE_DEG = 1e-6;
/** Ends whose headings differ by less are parallel: a survey gives 01L and 01R the same heading or nearly. */
const PARALLEL_DEG = 2;

/** The angle between the wind and an end's heading, 0 to 180. */
function offWind(windFromTrue, headingTrue) {
  const d = Math.abs((((windFromTrue - headingTrue) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/**
 * @param {{ ends: Array<{ end: string, headingTrue: number }>, windFromTrue: number, speedKt: number,
 *   calmWindEnd: string|null }} i
 * @returns {string[]} the end, with its parallels in the order given, or [] (no ends, or a tie of two directions)
 */
function endsIntoWind({ ends, windFromTrue, speedKt, calmWindEnd }) {
  if (speedKt < CALM_RUNWAY_KT && calmWindEnd !== null && ends.some(e => e.end === calmWindEnd)) return [calmWindEnd];
  const ranked = ends.map(e => ({ ...e, off: offWind(windFromTrue, e.headingTrue) })).sort((a, b) => a.off - b.off);
  if (ranked.length === 0) return [];
  const [best] = ranked;
  const parallel = (e) => offWind(e.headingTrue, best.headingTrue) < PARALLEL_DEG;
  if (ranked.some(e => !parallel(e) && e.off - best.off < TIE_DEG)) return [];
  return ends.filter(parallel).map(e => e.end);
}

module.exports = { endsIntoWind, CALM_RUNWAY_KT };
