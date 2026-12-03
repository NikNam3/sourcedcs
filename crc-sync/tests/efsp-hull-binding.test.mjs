// Every hull names its carrier Facility, one to one (docs/wip/DES-ROLES.md §4.3a, ROLES-PLAN-S5 Task S1): checked when
// the EFSP is built, against the discovered facility files. A second carrier is two files: a facility file and a hull.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { carrierFacility, secondHull, writeCarriers, writeFacility, testfield } from './helpers/fixture-facilities.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { loadHulls } = require('../src/efsp/carrier/hull-config.js');
const { checkHullBinding, hullBinding } = require('../src/efsp/carrier/hull-binding.js');

const CARRIERS = { CRCSYNC_EFSP_CARRIERS_PATH: 'carriers/efsp-carriers.json' };

/** Builds the EFSP over the shipped files plus `facilities`, with the shipped hulls plus `hulls` (or `hulls` alone with `replace`). */
function build({ facilities = [], hulls = [], replace = false } = {}) {
  const paths = withPaths('efsp-hull-binding-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES, ...CARRIERS });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  for (const f of facilities) writeFacility(paths.file('facilities'), f);
  writeCarriers(paths.file('carriers'), hulls, { replace });
  return () => createEfsp({ env: paths.env, facilityConfig: createFacilityConfig({ env: paths.env }) });
}

test('the shipped hull is bound to the shipped carrier Facility', () => {
  const hulls = loadHulls();
  assert.deepEqual(hulls.map(h => [h.hullId, h.facility]), [['CVN-72', 'CARRIER']]);
  const efsp = build()();
  assert.equal(efsp.carrierStore.hullOfFacility('CARRIER'), 'CVN-72');
  assert.equal(efsp.carrierStore.facilityOfHull('CVN-72'), 'CARRIER');
  assert.equal(efsp.carrierStore.hullOfFacility('INCIRLIK'), null);
});

test('a second carrier Facility and its hull, added by files only, are bound', () => {
  const efsp = build({ facilities: [carrierFacility('C2', 'CARRIER2', 6, 'CVN-73')], hulls: [secondHull('CVN-73', 'WASHINGTON', 'CARRIER2')] })();
  assert.deepEqual(efsp.carrierStore.hullIds(), ['CVN-72', 'CVN-73']);
  assert.equal(efsp.carrierStore.hullOfFacility('CARRIER2'), 'CVN-73');
});

test('a hull without its facility stops start-up, naming the file', () => {
  const [base] = loadHulls();
  const { facility, ...bare } = base;
  assert.equal(facility, 'CARRIER');
  assert.throws(build({ hulls: [bare], replace: true }), /efsp-carriers\.json: CVN-72 names no "facility"/);
});

test('a hull naming a Facility no file has stops start-up', () => {
  assert.throws(build({ hulls: [secondHull('CVN-73', 'WASHINGTON', 'NOWHERE')] }), /hull CVN-73 names Facility NOWHERE, which no facility file has/);
});

test('a hull naming a Facility with no Marshal stops start-up', () => {
  assert.throws(build({ facilities: [testfield()], hulls: [secondHull('CVN-73', 'WASHINGTON', 'TESTFIELD')] }),
    /hull CVN-73 names Facility TESTFIELD, which has no CV_MARSHAL Position/);
});

test('two hulls naming one Facility stop start-up', () => {
  assert.throws(build({ hulls: [secondHull('CVN-73', 'WASHINGTON', 'CARRIER')] }), /hulls CVN-72 and CVN-73 both name Facility CARRIER/);
});

test('a carrier Facility no hull names stops start-up', () => {
  assert.throws(build({ facilities: [carrierFacility('C2', 'CARRIER2', 6, 'CVN-73')] }),
    /Facility CARRIER2 has a CV_MARSHAL Position but no hull names it/);
});

test('a hull listed twice stops start-up', () => {
  assert.throws(build({ hulls: [loadHulls()[0]] }), /hull CVN-72 is listed twice/);
});

test('checkHullBinding and hullBinding are pure over the hulls and the directory', () => {
  const directory = { getFacilityIds: () => ['A', 'B'], hasRole: (f, role) => role === 'CV_MARSHAL' };
  assert.equal(checkHullBinding([{ hullId: 'H1', facility: 'A' }, { hullId: 'H2', facility: 'B' }], directory), null);
  assert.match(checkHullBinding([{ hullId: 'H1', facility: 'A' }], directory), /Facility B has a CV_MARSHAL Position but no hull/);
  const b = hullBinding([{ hullId: 'H1', facility: 'A' }, { hullId: 'H2', facility: 'B' }]);
  assert.equal(b.hullOfFacility('B'), 'H2');
  assert.equal(b.facilityOfHull('H1'), 'A');
  assert.equal(b.hullOfFacility('C'), null);
});
