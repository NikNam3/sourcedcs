'use strict';

// How high a flight will be along its way (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §5): sectors lie on top of
// each other, so who comes next depends on the climb. Pure.

/** A climb or descent not begun yet counts as this (`local`). */
const EXPECTED_FPM = 1500;
/** Slower than this is not climbing or descending, as in the strip's altitude mark (`local`). */
const TREND_FPM = 300;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * @param {{ altFt: number, clearedFt: number|null, verticalFpm: number|null, groundSpeedKt: number|null }} flight
 * @returns {(nm: number) => number} the altitude `nm` ahead: towards `clearedFt` at the present rate when it leads there, else at
 *   EXPECTED_FPM; the present altitude when nothing is cleared or the speed is unknown
 */
function heightAhead({ altFt, clearedFt, verticalFpm, groundSpeedKt }) {
  if (![altFt, clearedFt, groundSpeedKt].every(finite) || groundSpeedKt <= 0) return () => altFt;
  const way = Math.sign(clearedFt - altFt);
  const rate = finite(verticalFpm) && verticalFpm * way >= TREND_FPM ? Math.abs(verticalFpm) : EXPECTED_FPM;
  const total = Math.abs(clearedFt - altFt);
  return (nm) => altFt + way * Math.min(total, (nm / groundSpeedKt) * 60 * rate);
}

module.exports = { heightAhead };
