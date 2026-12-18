// The Playwright harness's extra facility files (crc-desktop/e2e/fixtures/facilities, E2E_FACILITY_FIXTURES; ROLES-PLAN-S7
// P5) start beside the shipped files: a change to a facility file's shape that the fixtures no longer satisfy fails here,
// in a second, instead of the two-tower spec refusing to boot crc-sync.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withPaths } from './helpers/with-paths.mjs';

const require = createRequire(import.meta.url);
const { loadFacilities } = require('../src/facility/load.js');
const { createKeptFacility } = require('../src/efsp/kept-facility.js');
const { ROLES } = require('../src/efsp/authority/roles.js');

const FIXTURES = path.join(import.meta.dirname, '../../crc-desktop/e2e/fixtures/facilities');
const paths = withPaths('e2e-facility-fixtures-');
const { directory } = loadFacilities({ env: { ...paths.env, CRCSYNC_STATE_DIR: paths.file('state'), CRCSYNC_EFSP_FACILITY_DIR: FIXTURES } });
const kept = createKeptFacility({ directory });

test('the fixture directory holds facility files only', () => {
  const names = fs.readdirSync(FIXTURES);
  assert.ok(names.length > 0);
  for (const n of names) assert.match(n, /^efsp-facility-[a-z0-9-]+\.json$/, n);
});

test('KONYA starts beside the shipped Facilities, after them', () => {
  const shipped = ['INCIRLIK', 'ANKARA', 'ISTANBUL', 'NICOSIA', 'ERCAN', 'ATHENS', 'DAMASCUS', 'BEIRUT', 'TELAVIV', 'AMMAN', 'BAGHDAD'];
  assert.deepEqual(directory.facilityIds(), [...shipped, 'KONYA']);
  assert.deepEqual(kept.getFacilityIds(), [...shipped, 'KONYA']);
});

test('KONYA is its own Facility: its own fields and frequency owner, nothing of Incirlik\'s', () => {
  assert.deepEqual(directory.fieldsOfFacility('KONYA'), ['LTAN', 'LTAZ']);
  assert.deepEqual(directory.kept('KONYA').frequencyOwners, ['LTAN', 'LTAZ']);
  const file = fs.readFileSync(path.join(FIXTURES, 'efsp-facility-konya.json'), 'utf8');
  assert.ok(!file.includes('LTAG'), 'no Incirlik ICAO left in the copy');
  assert.ok(directory.positionsOf('KONYA').every(p => p.startsWith('KONYA_')));
});

test('KONYA has two GC, one per field', () => {
  assert.deepEqual(directory.positionsWithRole(ROLES.GC, 'KONYA'), ['KONYA_GC1', 'KONYA_GC2']);
  assert.equal(directory.movementAreaOwner('LTAN'), 'KONYA_GC1');
  assert.equal(directory.movementAreaOwner('LTAZ'), 'KONYA_GC2');
});
