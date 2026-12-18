'use strict';

// Who holds which hat (STATE-MODEL-PLAN-S2 Task 8): the sign-on picture of the position stores (src/efsp/position-store.js,
// one per Facility, built from the directory's consolidation, P3), read when asked so a sign-on shows at once.
//   staffed(pos)          someone is Primary there or covers it (consolidatedAt): who can answer there (guide §4.5;
//                         release-position.js isPresent). A Position no store holds is nobody's.
//   hatsOf(controllerId)  the Positions a controller works: the ones they are Primary at plus every unstaffed Position
//                         those cover (consolidation, docs/adr/0110), in the order of the Facilities and of their files'
//                         `positions`, the way a flight goes (H304).

/**
 * @param {{ directory, positionStores: Map<string, PositionStore> }} deps the stores keyed by Facility id
 */
function createStaffing({ directory, positionStores } = {}) {
  if (!directory || !(positionStores instanceof Map)) throw new Error('createStaffing: needs directory and positionStores (a Map)');
  const storeOf = (pos) => {
    const facilityId = directory.facilityOf(pos);
    return facilityId === null ? null : positionStores.get(facilityId) ?? null;
  };

  function staffed(pos) {
    const store = storeOf(pos);
    return !!store && (store.isStaffed(pos) || !!store.consolidatedAt(pos));
  }

  function hatsOf(controllerId) {
    if (typeof controllerId !== 'string' || !controllerId) return [];
    const facilities = directory.facilityIds().filter(f => positionStores.has(f));
    const primary = new Set(facilities.flatMap(f => positionStores.get(f).primaryPositionsOf(controllerId)));
    return facilities.flatMap((f) => {
      const store = positionStores.get(f);
      return directory.positionsOf(f).filter(p => primary.has(p) || (!store.isStaffed(p) && primary.has(store.consolidatedAt(p))));
    });
  }

  return { staffed, hatsOf };
}

module.exports = { createStaffing };
