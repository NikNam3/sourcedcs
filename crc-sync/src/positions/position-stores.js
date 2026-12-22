'use strict';

// One PositionStore per Facility (STATE-MODEL-PLAN-S2 Task 14, P3): sign-on, Primary and Observer (position-store.js),
// built from the facility directory, each Position's consolidation list `directory.consolidationOf` (the hat order of
// staffing.js, Task 8), and its frequencies from the SOT's answer (service-frequencies.js). No hand-back: it was TACTICAL's (H204). A
// consolidation list may name another Facility's Position (docs/adr/0132 §5): each store asks that Position's own
// store, found through facilityOf when it is asked, never itself.

const { PositionStore } = require('./position-store');

/**
 * @param {{ directory: object, serviceFrequencies: object, clock: { now() }, isAbsent: (controllerId) => boolean }} deps
 * @returns {Map<string, PositionStore>} facilityId -> store, in the Facilities' order
 */
function createPositionStores({ directory, serviceFrequencies, clock, isAbsent }) {
  const stores = new Map();
  const otherStoreOf = (self, positionId) => {
    const other = stores.get(directory.facilityOf(positionId));
    return other && other !== self ? other : null;
  };
  for (const facilityId of directory.facilityIds()) {
    const ids = directory.positionsOf(facilityId);
    const consolidation = Object.fromEntries(ids.map(p => [p, directory.consolidationOf(p)]).filter(([, list]) => list.length));
    const store = new PositionStore(ids, { consolidation }, {
      clock, isAbsent, frequencies: () => serviceFrequencies.positionFrequencies(facilityId),
      staffedElsewhere: (positionId) => { const other = otherStoreOf(store, positionId); return !!other && other.isStaffed(positionId); },
      consolidatedElsewhere: (positionId) => { const other = otherStoreOf(store, positionId); return other ? other.consolidatedAt(positionId) : null; },
    });
    stores.set(facilityId, store);
  }
  return stores;
}

module.exports = { createPositionStores };
