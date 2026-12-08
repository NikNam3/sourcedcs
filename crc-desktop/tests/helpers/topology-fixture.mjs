/* The snapshot's `facilityTopology` as the shipped crc-sync config sends it (docs/wip/DES-ROLES.md §4.7): built by
   crc-sync's own `wireTopology()` (src/efsp/facility-topology.js) over the facility directory crc-sync loads from
   crc-sync/config's efsp-facility-*.json (src/facility/load.js, ADR 0177), so it is never a hand copy. The state directory
   is a path that does not exist, so a checkout's state/ never leaks in. A fresh copy per call, so a test may add to it.

   shippedTopology({ ranges: ['RNG1'] }) gives RANGES those derived Positions (the shipped airspace list has none). */

import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadFacilities } = require('../../../crc-sync/src/facility/load.js');
const { createKeptFacility } = require('../../../crc-sync/src/efsp/kept-facility.js');
const { wireTopology } = require('../../../crc-sync/src/efsp/facility-topology.js');

let _shipped = null;

/** crc-sync's facility directory and its kept-facility view over the shipped files only (built once; RANGES set per call). */
export function shippedFacility() {
  if (!_shipped) {
    const nowhere = path.join(os.tmpdir(), `crc-topology-fixture-no-state-${process.pid}`);
    const { directory } = loadFacilities({ env: { CRCSYNC_STATE_DIR: nowhere, CRCSYNC_EFSP_FACILITY_DIR: nowhere } });
    _shipped = { directory, facility: createKeptFacility({ directory }) };
  }
  return _shipped;
}

export function shippedTopology({ ranges = [] } = {}) {
  const { directory, facility } = shippedFacility();
  facility.setRangePositionIds(ranges);
  return wireTopology(facility, directory);
}
