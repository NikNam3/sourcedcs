'use strict';

// The "acting as" list's model (radar-panel.js draws it): every Position of every Facility the snapshot's
// `facilityTopology` names, Facilities in display order and derived ones (RANGES) last, a Facility with no Position left
// out. Before the first snapshot there is no list to offer (DES-ROLES §4.7, ruling 2a): the state is `connecting`.

import { allFacilityIds, hasTopology, positionsOf } from './facility-topology.js';

/** `{ state: 'connecting' | 'ready', positions: [{ facilityId, positionId }] }`. */
export function actingAsModel() {
  if (!hasTopology()) return { state: 'connecting', positions: [] };
  return { state: 'ready', positions: allFacilityIds().flatMap(facilityId => positionsOf(facilityId).map(positionId => ({ facilityId, positionId }))) };
}
