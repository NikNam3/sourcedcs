// roleOf, facilityOf, positionsWithRole and hasRole over every Facility (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { ROLES } = require('../src/efsp/authority/roles.js');

const make = () => createFacilityConfig({ env: withPaths('efsp-facility-directory-', FACILITIES).env });

test('roleOf: a Position\'s role, RANGE for a range, null for nobody', () => {
  const fc = make();
  assert.equal(fc.roleOf('CV_APP2'), ROLES.CV_APP);
  assert.equal(fc.roleOf('LC'), ROLES.LC);
  assert.equal(fc.roleOf('NOPE'), null);
});

test('facilityOf: the Facility holding a Position, null for nobody', () => {
  const fc = make();
  assert.equal(fc.facilityOf('CV_DEP'), 'CARRIER');
  assert.equal(fc.facilityOf('CTR'), 'CENTER');
  assert.equal(fc.facilityOf('NOPE'), null);
});

test('positionsWithRole: every Position with the role in that Facility, in file order; [] for none', () => {
  const fc = make();
  assert.deepEqual(fc.positionsWithRole('CARRIER', ROLES.CV_APP), ['CV_APP1', 'CV_APP2']);
  assert.deepEqual(fc.positionsWithRole('INCIRLIK', ROLES.CTR), []);
  assert.deepEqual(fc.positionsWithRole('NOPE', ROLES.LC), []);
  const list = fc.positionsWithRole('CARRIER', ROLES.CV_APP);
  list.push('X');
  assert.deepEqual(fc.positionsWithRole('CARRIER', ROLES.CV_APP), ['CV_APP1', 'CV_APP2'], 'a copy each time');
});

test('hasRole: whether a Facility holds a role', () => {
  const fc = make();
  assert.equal(fc.hasRole('CARRIER', ROLES.CV_MARSHAL), true);
  assert.equal(fc.hasRole('INCIRLIK', ROLES.CV_MARSHAL), false);
  assert.equal(fc.hasRole('NOPE', ROLES.LC), false);
});

test('a range Position is RANGE in RANGES once the airspace names it', () => {
  const fc = make();
  fc.setRangePositionIds(['R1']);
  assert.equal(fc.roleOf('R1'), ROLES.RANGE);
  assert.equal(fc.facilityOf('R1'), 'RANGES');
  assert.deepEqual(fc.positionsWithRole('RANGES', ROLES.RANGE), ['R1']);
});

test('a setFacilityConfig change is answered at once', () => {
  const fc = make();
  const c = fc.getFacilityConfig('CENTER');
  c.positions.push('CTR2'); c.positionClasses.CTR2 = 'CIVIL_ATC'; c.positionRoles.CTR2 = 'CTR'; c.positionLetters.CTR2 = 'C';
  c.positionRadars.CTR2 = []; c.bays.CTR2 = [{ bayId: 'ctr2-bay', rackIds: ['r1'] }];
  assert.equal(fc.setFacilityConfig(c, 'CENTER'), true);
  assert.deepEqual(fc.positionsWithRole('CENTER', ROLES.CTR), ['CTR', 'CTR2']);
  assert.equal(fc.facilityOf('CTR2'), 'CENTER');
});

test('there is no singular positionWithRole (DES-ROLES §4.2: several Positions may share a role)', () => {
  assert.equal('positionWithRole' in make(), false);
});

test('every Position of every Facility answers back to its own Facility and role', () => {
  const fc = make();
  fc.setRangePositionIds(['R1', 'R2']);
  for (const id of fc.getFacilityIds()) {
    for (const p of fc.getPositionSet(id)) {
      assert.equal(fc.facilityOf(p), id, p);
      assert.ok(fc.positionsWithRole(id, fc.roleOf(p)).includes(p), p);
      assert.equal(fc.hasRole(id, fc.roleOf(p)), true, p);
    }
  }
});
