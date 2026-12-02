/* The snapshot's `facilityTopology` as the shipped crc-sync config sends it (docs/wip/DES-ROLES.md §4.7): built by
   crc-sync's own `wireTopology()` (src/efsp/topology.js) over crc-sync/config's efsp-facility-*.json, so it is never a
   hand copy. The state directory is a path that does not exist, so a checkout's state/ never leaks in. A fresh copy
   per call, so a test may add to it.

   shippedTopology({ ranges: ['RNG1'] }) gives RANGES those derived Positions (the shipped airspace list has none). */

import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../../../crc-sync/src/efsp/facility-config.js');

let _config = null;

/** The server's facility config over the shipped files only (built once; RANGES set per call). */
export function shippedFacilityConfig() {
  if (!_config) {
    const nowhere = path.join(os.tmpdir(), `crc-topology-fixture-no-state-${process.pid}`);
    _config = createFacilityConfig({ env: { CRCSYNC_STATE_DIR: nowhere, CRCSYNC_EFSP_FACILITY_DIR: nowhere } });
  }
  return _config;
}

export function shippedTopology({ ranges = [] } = {}) {
  const config = shippedFacilityConfig();
  config.setRangePositionIds(ranges);
  return config.topology.wireTopology();
}
