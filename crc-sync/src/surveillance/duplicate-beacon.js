'use strict';

// The duplicate beacon (STATE-MODEL-PLAN-S4-ALERTS Task 10; STARS "DB", TC-17-61): a discrete Mode 3/A code that two or
// more tracks of the picture report at once. A shared code (1200, 4000, every xx00, ...; us-special-codes.js
// isSharedCode) is many aircraft's by design and never a duplicate. The hub works the set out once per tick over every
// described track (ws-hub.js _refreshLabels); presentation.js marks `ssr.duplicate` on a track whose code is in it, so
// only a session that sees the code is told.

const { isSharedCode } = require('../codes/us-special-codes.js');

/**
 * @param {Iterable<{ transponder: { code: string|null }|null }>} described Surveillance#describe() of each track
 * @returns {Set<string>} the duplicated discrete codes
 */
function duplicateCodes(described) {
  const seen = new Set();
  const dup = new Set();
  for (const d of described) {
    const code = d?.transponder?.code;
    if (!code || isSharedCode(code)) continue;
    if (seen.has(code)) dup.add(code);
    else seen.add(code);
  }
  return dup;
}

module.exports = { duplicateCodes };
