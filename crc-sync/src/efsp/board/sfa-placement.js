'use strict';

// A Strip is never placed on an SFA Rack that has no frequency (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md §5.2): the
// Rack IS the flight's frequency (sfa.js), and with no SOT record for its service (or no answer at all) there is none to
// give. MoveStrip and TransferStrip refuse it before the Strip changes. A Strip already on that Rack may be re-ordered
// on it: that places nothing.

/** `{ ok: false, reason, detail }` when `strip` may not be placed on `rackId` of `bayId`, else null. */
function sfaRackRefusal(ctx, strip, bayId, rackId) {
  if (strip.bayId === bayId && strip.rackId === rackId) return null;
  if (!ctx.rules.sfaRackWithoutFrequency(bayId, rackId)) return null;
  return {
    ok: false, reason: 'VALIDATION_ERROR',
    detail: `${rackId} has no frequency (the SOT holds none for it): file the Strip on a Rack with one`,
  };
}

module.exports = { sfaRackRefusal };
