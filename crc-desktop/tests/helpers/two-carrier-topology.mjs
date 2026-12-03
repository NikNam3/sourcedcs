/* The snapshot pieces a client sees with a second carrier Facility added by files only (crc-sync DES-ROLES §4.3a, §7):
   the shipped facility files plus crc-sync's carrierFacility('C2', 'CARRIER2', 6, 'CVN-73'), through crc-sync's own
   createFacilityConfig and wireTopology, so nothing here is a hand copy. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { carrierFacility, writeFacility } from '../../../crc-sync/tests/helpers/fixture-facilities.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../../../crc-sync/src/efsp/facility-config.js');

/** { facilityTopology, positionLetters } as the server's snapshot carries them. */
export function twoCarrierSnapshotParts() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-two-carriers-'));
  writeFacility(dir, carrierFacility('C2', 'CARRIER2', 6, 'CVN-73'));
  const config = createFacilityConfig({ env: { CRCSYNC_STATE_DIR: path.join(dir, 'nowhere'), CRCSYNC_EFSP_FACILITY_DIR: dir } });
  config.setRangePositionIds([]);
  const facilityTopology = config.topology.wireTopology();
  const positionLetters = config.allPositionLetters();
  return { facilityTopology, positionLetters };
}

/** A hull view as the server sends it, reduced to what the client reads in these tests. */
export const hullView = (hullId, facilityId, caseValue, extra = {}) => ({
  hullId, facilityId, recoveryCase: { value: caseValue }, derived: { MAIN: [], CASE_I: [], CASE_II_III: [] }, ...extra,
});
