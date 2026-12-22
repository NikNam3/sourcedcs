'use strict';

// A controller's suppress of one alert at one Position (docs/adr/0145, H173 VQ-A; lifted from conflict-alert.js).
// JO 7110.65BB para 5-14-6 c.1 (STARS): "The suppress function may be used to suppress the display of a specific CA/MCI
// alert"; para 5-13-1 c.1(a) (ERAM): "between specific aircraft for a specific alert"; c.4 / c.3: not "at or for another
// control position without being coordinated". So a suppression is per alert id, per Position, stamped in mission time,
// and lasts as long as that alert: `prune` forgets every alert the tick no longer finds, so the next alert between the
// same aircraft is a new one, shown in full. It changes only how the alert is shown at that Position.

/** @param {{clock?: {now: () => number}}} [deps] */
function createSuppression({ clock = null } = {}) {
  const byAlert = new Map(); // alert id -> Map(positionId -> { facilityId, positionId, by, at })

  /** Suppress or restore `alertId` at each Position of `positions`. */
  function set(alertId, positions, suppress, by = null) {
    let at = byAlert.get(alertId);
    for (const p of positions) {
      if (suppress) {
        if (!at) { at = new Map(); byAlert.set(alertId, at); }
        if (!at.has(p.positionId)) at.set(p.positionId, { facilityId: p.facilityId, positionId: p.positionId, by, at: clock ? clock.now() : null });
      } else if (at) {
        at.delete(p.positionId);
      }
    }
    if (at && !at.size) byAlert.delete(alertId);
  }

  /** @returns {string[]} the ones of `positionIds` where `alertId` is suppressed */
  function suppressedAt(alertId, positionIds) {
    const at = byAlert.get(alertId);
    return at ? positionIds.filter(id => at.has(id)) : [];
  }

  /** Forgets every alert not in `liveIds`. */
  function prune(liveIds) {
    if (!byAlert.size) return;
    for (const id of [...byAlert.keys()]) if (!liveIds.has(id)) byAlert.delete(id);
  }

  return { set, suppressedAt, prune, size: () => byAlert.size, entry: (alertId, positionId) => byAlert.get(alertId)?.get(positionId) ?? null };
}

module.exports = { createSuppression };
