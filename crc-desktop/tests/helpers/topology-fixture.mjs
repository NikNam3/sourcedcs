/* The snapshot's `facilityTopology` as the shipped crc-sync config sends it (docs/wip/DES-ROLES.md §4.7): built by
   crc-sync's own `wireTopology()` (src/facility/wire-topology.js) over the facility directory crc-sync loads from
   crc-sync/config's efsp-facility-*.json (src/facility/load.js, ADR 0177), so it is never a hand copy. The state directory
   is a path that does not exist, so a checkout's state/ never leaks in. A fresh copy per call, so a test may add to it. */

import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadFacilities } = require('../../../crc-sync/src/facility/load.js');
const { wireTopology } = require('../../../crc-sync/src/facility/wire-topology.js');

let _shipped = null;

/** crc-sync's facility directory over the shipped files only (built once). */
export function shippedFacility() {
  if (!_shipped) {
    const nowhere = path.join(os.tmpdir(), `crc-topology-fixture-no-state-${process.pid}`);
    const { directory } = loadFacilities({ env: { CRCSYNC_STATE_DIR: nowhere, CRCSYNC_EFSP_FACILITY_DIR: nowhere } });
    _shipped = { directory };
  }
  return _shipped;
}

export function shippedTopology() {
  return wireTopology(shippedFacility().directory);
}
