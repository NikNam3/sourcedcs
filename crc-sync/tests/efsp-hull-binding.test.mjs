// The hull binding's pure half (src/efsp/carrier/hull-binding.js): every hull names its carrier Facility, one to one
// (docs/wip/DES-ROLES.md §4.3a). No shipped Facility is a carrier now (H204), so nothing binds at start-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { checkHullBinding, hullBinding } = require('../src/efsp/carrier/hull-binding.js');

test('checkHullBinding and hullBinding are pure over the hulls and the directory', () => {
  const directory = { getFacilityIds: () => ['A', 'B'], hasRole: (f, role) => role === 'CV_MARSHAL' };
  assert.equal(checkHullBinding([{ hullId: 'H1', facility: 'A' }, { hullId: 'H2', facility: 'B' }], directory), null);
  assert.match(checkHullBinding([{ hullId: 'H1', facility: 'A' }], directory), /Facility B has a CV_MARSHAL Position but no hull/);
  const b = hullBinding([{ hullId: 'H1', facility: 'A' }, { hullId: 'H2', facility: 'B' }]);
  assert.equal(b.hullOfFacility('B'), 'H2');
  assert.equal(b.facilityOfHull('H1'), 'A');
  assert.equal(b.hullOfFacility('C'), null);
});
