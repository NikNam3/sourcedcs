'use strict';

/* The squadron-wide "day" starts at 05:00 UTC, fixed (no DST, see
   ACTIVITY_SCORE.md), so a late-night session is not split over two days. The
   boundary is on a full UTC hour: every minute of one UTC hour is in one day. */
const DAY_BOUNDARY_OFFSET_MS = 5 * 3600000;

/* 'YYYY-MM-DD' of the squadron day a time is in. */
function localDateKey(ms) {
  return new Date(ms - DAY_BOUNDARY_OFFSET_MS).toISOString().slice(0, 10);
}

module.exports = { localDateKey };
