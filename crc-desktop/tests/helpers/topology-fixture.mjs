/* The snapshot's `facilityTopology` as the shipped crc-sync config sends it (docs/wip/DES-ROLES.md §4.7): built by
   crc-sync's own `wireTopology()` (src/efsp/topology.js) over crc-sync/config's efsp-facility-*.json, so it is never a
   hand copy. The state directory is a path that does not exist, so a checkout's state/ never leaks in. A fresh copy
   per call, so a test may add to it.

   shippedTopology({ ranges: ['RNG1'] }) gives RANGES those derived Positions (the shipped airspace list has none). */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../../../crc-sync/src/efsp/facility-config.js');

let _config = null;

// Until the server lane's S3 (ROLES-PLAN-S6) merges, wireTopology() sends no `derived`: mark the Facility with no
// display order (RANGES), as S3 will. A no-op once the server sends it; the supervisor deletes it after the merge.
export const withDerived = (list) => list.map(e => ('derived' in e ? e : { ...e, derived: e.displayOrder === null }));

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
  return withDerived(config.topology.wireTopology());
}

/**
 * crc-sync's facility config over the shipped files plus `fixtures` (facility files, crc-sync's
 * tests/helpers/fixture-facilities.mjs) in a fresh facility directory: a Facility the shipped config lacks, such as a
 * field with no AP. `topologyWithFacilities` is its wire topology.
 */
export function facilityConfigWith(fixtures) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-topology-fixture-'));
  for (const f of fixtures) fs.writeFileSync(path.join(dir, `efsp-facility-${f.facility.toLowerCase()}.json`), JSON.stringify(f));
  return createFacilityConfig({ env: { CRCSYNC_STATE_DIR: path.join(dir, 'no-state'), CRCSYNC_EFSP_FACILITY_DIR: dir } });
}

export function topologyWithFacilities(fixtures, { ranges = [] } = {}) {
  const config = facilityConfigWith(fixtures);
  config.setRangePositionIds(ranges);
  return withDerived(config.topology.wireTopology());
}
