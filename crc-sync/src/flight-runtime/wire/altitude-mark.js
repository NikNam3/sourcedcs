'use strict';

// ERAM's field B character (STATE-MODEL-PLAN-S4-ALERTS Task 8; research §5.3, TC-17-61's taxonomy): the strip and the
// data block write `<assigned><char><reported>`, the character saying how the reported Mode C stands to the assigned
// altitude. Computed here and sent on the record (session-view.js), so the client only writes it:
//   C      within MARK_TOLERANCE_FT of the assigned altitude (a block: anywhere inside it)
//   ↑ / ↓  below it and climbing / above it and descending, faster than MARK_TREND_FPM
//   + / -  above / below it otherwise (climbed through, descended below, or level off it)
//   XXXX   no Mode C
//   VFR/   a VFR flight nobody assigned an altitude (it is the pilot's)
// No character (null) without a track, nor for an IFR flight without an assigned altitude. '' below it once cleared for the approach: it comes down
// as published then (4-8-1), and the scope draws no arrow back up either. ERAM's `T` (interim altitude) has no counterpart: the vertical
// fact has no interim altitude. [SOURCE-DEFINED]: the tolerance is the scope's arrow's (200 ft); the trend threshold
// is ours.

const MARK_TOLERANCE_FT = 200;
const MARK_TREND_FPM = 300;

/** The assigned band in feet, [lo, hi], or null. */
function bandOf(vertical) {
  const v = vertical?.values;
  if (!v) return null;
  if (Number.isInteger(v.lo) && Number.isInteger(v.hi)) return [v.lo * 100, v.hi * 100];
  if (Number.isInteger(v.alt)) return [v.alt * 100, v.alt * 100];
  return null;
}

/**
 * @param {{ facts: object }} flight
 * @param {{ modeCFt: number|null, verticalFpm: number|null }|null} track the bound track's view (track-view.js)
 * @returns {string|null}
 */
function altitudeMark(flight, track) {
  if (!track) return null;
  const band = bandOf(flight.facts.vertical);
  if (!band) return flight.facts.rules?.state === 'VFR' ? 'VFR/' : null;
  const mc = track.modeCFt;
  if (!Number.isFinite(mc)) return 'XXXX';
  const [lo, hi] = band;
  if (mc >= lo - MARK_TOLERANCE_FT && mc <= hi + MARK_TOLERANCE_FT) return 'C';
  const fpm = Number.isFinite(track.verticalFpm) ? track.verticalFpm : 0;
  if (mc < lo && flight.facts.lateral?.state === 'APPROACH_CLEARED') return '';
  if (mc < lo) return fpm > MARK_TREND_FPM ? '↑' : '-';
  return fpm < -MARK_TREND_FPM ? '↓' : '+';
}

module.exports = { altitudeMark, MARK_TOLERANCE_FT, MARK_TREND_FPM };
