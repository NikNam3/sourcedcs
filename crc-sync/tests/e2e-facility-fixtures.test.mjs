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
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const FIXTURES = path.join(import.meta.dirname, '../../crc-desktop/e2e/fixtures/facilities');
const paths = withPaths('e2e-facility-fixtures-');
const config = createFacilityConfig({ env: { ...paths.env, CRCSYNC_STATE_DIR: paths.file('state'), CRCSYNC_EFSP_FACILITY_DIR: FIXTURES } });

test('the fixture directory holds facility files only', () => {
  const names = fs.readdirSync(FIXTURES);
  assert.ok(names.length > 0);
  for (const n of names) assert.match(n, /^efsp-facility-[a-z0-9-]+\.json$/, n);
});

test('KONYA starts beside the shipped Facilities, after them, RANGES last', () => {
  assert.deepEqual(config.getFacilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'KONYA', 'RANGES']);
  assert.equal(config.getFacilityConfig('KONYA').displayOrder, 100);
});

test('KONYA is its own field: ICAO LTAN, its own frequency owner, nothing of Incirlik\'s', () => {
  const konya = config.getFacilityConfig('KONYA');
  assert.equal(konya.runwayStatus.airportIcao, 'LTAN');
  assert.deepEqual(konya.frequencyOwners, ['LTAN']);
  assert.ok(!JSON.stringify(konya).includes('LTAG'), 'no Incirlik ICAO left in the copy');
  assert.ok(konya.positions.every(p => p.startsWith('KONYA_')));
});

test('KONYA has two GC, and every sender to GC names both as its receivers (the controller picks)', () => {
  assert.deepEqual(config.positionsWithRole('KONYA', 'GC'), ['KONYA_GC1', 'KONYA_GC2']);
  for (const from of ['KONYA_CD', 'KONYA_LC']) {
    assert.deepEqual(config.receiverFor('KONYA', from, 'GC'), { choices: ['KONYA_GC1', 'KONYA_GC2'] }, from);
  }
});

test('KONYA\'s topology: its AP hands departures to CTR and takes CTR\'s arrivals; its hat is CTR\'s', () => {
  assert.deepEqual(config.topology.handoffTargetsFor('KONYA_AP', 'DEPARTURE'), [{ facilityId: 'CENTER', positionId: 'CTR' }]);
  assert.ok(config.topology.handoffTargetsFor('CTR', 'ARRIVAL').some(t => t.positionId === 'KONYA_AP'));
  assert.deepEqual(config.topology.hatCandidatesOf('KONYA_AP'), ['CTR']);
  assert.deepEqual(config.topology.handoffTargetsFor('KONYA_LC', 'DEPARTURE'), [], 'no Konya departure is offered to Incirlik');
});
