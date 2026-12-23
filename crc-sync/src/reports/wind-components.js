'use strict';

// Head and crosswind on a runway: the formula of perf/src/core/inputs/derive.ts `windComponents`, copied (perf is a static
// app nothing can import from) and held to its test values (tests/reports-values.test.mjs). The headwind counts the steady wind,
// since a gust is not there all the time; the crosswind counts the gust, since the aircraft must take it. Pure.

/**
 * @param {{ fromDeg: number, speedKt: number, gustKt: number|null }} wind on the same north as the heading
 * @param {number} headingDeg
 * @returns {{ headwindKt: number, crosswindKt: number }} whole knots; headwind < 0 is a tailwind, crosswind > 0 from the right
 */
function windComponents({ fromDeg, speedKt, gustKt }, headingDeg) {
  const angle = ((fromDeg - headingDeg) * Math.PI) / 180;
  const whole = (kt) => Math.round(kt) || 0; // never -0
  return { headwindKt: whole(speedKt * Math.cos(angle)), crosswindKt: whole((gustKt ?? speedKt) * Math.sin(angle)) };
}

module.exports = { windComponents };
