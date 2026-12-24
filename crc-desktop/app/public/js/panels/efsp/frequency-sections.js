'use strict';
import { freqHeld } from './frequency-as.js';
import { frequencyFacilityIds, frequencySections, getFrequencyOwners, getFrequencyRows } from './frequency-state.js';

// Which Facilities the FREQUENCIES panel draws, in order. Split from frequency-panel.js.

/** Whether the Facility has an SFA pool (crc-sync docs/adr/0117): it has SFA rows (the snapshot carries no Bays any more). */
export function hasSfaPool(facilityId) {
  return getFrequencyRows(facilityId).some(r => r.kind === 'SFA');
}

/** The sections to draw: the rows', and an own Facility with none yet (so one can be added). */
export function drawnSections() {
  const sections = frequencySections(getFrequencyRows());
  for (const facilityId of frequencyFacilityIds()) {
    if (sections.some(s => s.facilityId === facilityId) || !freqHeld(facilityId).length) continue;
    if (getFrequencyOwners(facilityId).length || hasSfaPool(facilityId)) sections.push({ facilityId, owners: [] });
  }
  // File order, OTHER last: an empty own Facility goes where the file puts it.
  const order = frequencyFacilityIds();
  return sections.sort((x, y) => (x.facilityId === null) - (y.facilityId === null) || order.indexOf(x.facilityId) - order.indexOf(y.facilityId));
}
