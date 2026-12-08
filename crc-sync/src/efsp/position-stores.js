'use strict';

// One PositionStore per Facility (STATE-MODEL-PLAN-S2 Task 14, P3): sign-on, Primary and Observer (position-store.js),
// built from the kept facility view (kept-facility.js) with each Position's consolidation list from the directory
// (`directory.consolidationOf`, the hat order of staffing.js, Task 8). No hand-back: it was TACTICAL's (H204). A
// consolidation list may name another Facility's Position (docs/adr/0132 §5): each store asks that Position's own
// store, found through facilityOf when it is asked, never itself.

const { PositionStore } = require('./position-store');

/**
 * @param {{ facility: object, directory: object, clock: { now() }, isAbsent: (controllerId) => boolean }} deps
 *   `facility` kept-facility.js's view (the RANGES Facility included)
 * @returns {Map<string, PositionStore>} facilityId -> store, in the Facilities' order
 */
function createPositionStores({ facility, directory, clock, isAbsent }) {
  const stores = new Map();
  const otherStoreOf = (self, positionId) => {
    const other = stores.get(facility.facilityOf(positionId));
    return other && other !== self ? other : null;
  };
  for (const facilityId of facility.getFacilityIds()) {
    const ids = facility.getPositionSet(facilityId);
    const consolidation = Object.fromEntries(ids.map(p => [p, directory.consolidationOf(p)]).filter(([, list]) => list.length));
    const store = new PositionStore(ids, { consolidation, handBack: {} }, {
      clock, isAbsent, frequencies: () => facility.getPositionFrequencies(facilityId),
      staffedElsewhere: (positionId) => { const other = otherStoreOf(store, positionId); return !!other && other.isStaffed(positionId); },
      consolidatedElsewhere: (positionId) => { const other = otherStoreOf(store, positionId); return other ? other.consolidatedAt(positionId) : null; },
    });
    stores.set(facilityId, store);
  }
  return stores;
}

module.exports = { createPositionStores };
