'use strict';

// The radio set's inputs from the EFSP state, read where they live (never copied): the Positions this session is
// signed on at, Primary or Observer (S-RADIO-1 RQ14, signed-on-state.js), those they cover meanwhile, and the frequency table rows (frequency-state.js).
// radio-set.js stays pure: the panel passes it what this returns. Both change under change-bus topic `positions`
// (a sign-on ack, a coverage message that moves Primary/Observer, a frequency delta) or `snapshot`.

import { getCoveredPositions, getSignedOnPositions, isObserverAt, signedOnFacilityIds } from '../panels/efsp/signed-on-state.js';
import { getFrequencyRows } from '../panels/efsp/frequency-state.js';
import { facilityIds } from '../panels/efsp/facility-topology.js';

/** Every Facility the client knows: the snapshot's topology (none before it), then any the frequency table or a sign-on names. */
function knownFacilityIds(rows) {
  const ids = [...facilityIds()];
  for (const f of [...rows.map(r => r.facilityId), ...signedOnFacilityIds()]) if (f && !ids.includes(f)) ids.push(f);
  return ids;
}

/** `{ staffed: [{ facilityId, positionId, observer, covered }], rows }`, in staffing order per Facility, the covered ones last. */
export function readRadioInputs() {
  const rows = getFrequencyRows();
  const staffed = knownFacilityIds(rows).flatMap(facilityId => [
    ...getSignedOnPositions(facilityId).map(positionId => ({ facilityId, positionId, observer: isObserverAt(facilityId, positionId), covered: false })),
    ...getCoveredPositions(facilityId).map(positionId => ({ facilityId, positionId, observer: false, covered: true })),
  ]);
  return { staffed, rows };
}
