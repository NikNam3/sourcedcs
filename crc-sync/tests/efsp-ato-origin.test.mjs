// Where an ATO import lands (docs/wip/DES-ROLES.md §4.3a, ROLES-PLAN-S5 Task S4): the acting TAC_C2 Position's own
// Facility, its one Bay implying TASKED, that Bay's one Rack. No literal origin: a second tactical Facility imports into its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { tacticalFacility, writeFacility } from './helpers/fixture-facilities.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { importOriginFor } = require('../src/efsp/ato/ato-origin.js');

function configWith(fixtures = []) {
  const paths = withPaths('efsp-ato-origin-', { ...FACILITIES });
  for (const f of fixtures) writeFacility(paths.file('facilities'), f);
  return createFacilityConfig({ env: paths.env });
}

test('the shipped TAC_C2 imports into its own tasked Bay', () => {
  assert.deepEqual(importOriginFor(configWith(), 'TAC_C2'), { facilityId: 'TACTICAL', positionId: 'TAC_C2', bayId: 'tac-c2-tasked', rackId: 'main' });
});

test('a second tactical Facility imports into its own', () => {
  const config = configWith([tacticalFacility('T2', 'TACTICAL2', 7)]);
  assert.deepEqual(importOriginFor(config, 'T2_TAC_C2'), { facilityId: 'TACTICAL2', positionId: 'T2_TAC_C2', bayId: 't2-tac-c2-tasked', rackId: 'main' });
  assert.equal(importOriginFor(config, 'TAC_C2').facilityId, 'TACTICAL');
});

test('only a TAC_C2 Position imports, and an unknown Position is refused', () => {
  const config = configWith();
  assert.deepEqual(importOriginFor(config, 'AIC').refusal.reason, 'PERMISSION_DENIED');
  assert.match(importOriginFor(config, 'GCI').refusal.detail, /only a TAC_C2 Position imports an ATO/);
  assert.equal(importOriginFor(config, 'NOPE').refusal.reason, 'VALIDATION_ERROR');
});

test('two Bays implying TASKED, or none, is a refusal naming them, never the first', () => {
  const two = tacticalFacility('T2', 'TACTICAL2', 7);
  two.bays.T2_TAC_C2.push({ bayId: 't2-tac-c2-tasked-b', rackIds: ['main'], impliesState: 'TASKED' });
  const r = importOriginFor(configWith([two]), 'T2_TAC_C2');
  assert.equal(r.refusal.reason, 'VALIDATION_ERROR');
  assert.match(r.refusal.detail, /T2_TAC_C2 needs exactly one Bay implying TASKED .*has 2 \(t2-tac-c2-tasked, t2-tac-c2-tasked-b\)/);
  const none = tacticalFacility('T3', 'TACTICAL3', 8);
  none.bays.T3_TAC_C2 = none.bays.T3_TAC_C2.filter(b => b.impliesState !== 'TASKED');
  assert.match(importOriginFor(configWith([none]), 'T3_TAC_C2').refusal.detail, /has none/);
});
