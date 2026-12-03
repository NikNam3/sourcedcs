// The carrier state per carrier Facility (docs/wip/DES-ROLES.md §4.3a, ROLES-PLAN-S5 Task S2): one record per hull,
// each hull bound to its Facility; a hull's lanes are its own Facility's feed order; with several hulls a call that names
// none is about no hull (never the first). With one hull it is that one: unique by configuration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { classPermission } from './helpers/permission.mjs';

const require = createRequire(import.meta.url);
const { CarrierStore } = require('../src/efsp/carrier-store.js');
const { loadHulls } = require('../src/efsp/carrier/hull-config.js');

const [SHIPPED] = loadHulls();
const H1 = { ...SHIPPED, hullId: 'H1', facility: 'SHIP1' };
const H2 = { ...SHIPPED, hullId: 'H2', facility: 'SHIP2', match: { ...SHIPPED.match, unitName: 'OTHER' } };
const LANES = { H1: ['S1_A', 'S1_B'], H2: ['S2_A'] };

function twoShips({ staffed = () => true } = {}) {
  return new CarrierStore({ hulls: [H1, H2], permission: classPermission(), clock: { now: () => 0 }, isStaffed: staffed, lanes: (hullId) => LANES[hullId] });
}

test('each hull is its Facility, and its view says which', () => {
  const store = twoShips();
  assert.equal(store.hullOfFacility('SHIP2'), 'H2');
  assert.equal(store.facilityOfHull('H1'), 'SHIP1');
  assert.equal(store.view('H1').facilityId, 'SHIP1');
  assert.equal(store.view('H2').facilityId, 'SHIP2');
  assert.deepEqual(store.getAll().map(v => [v.hullId, v.facilityId]), [['H1', 'SHIP1'], ['H2', 'SHIP2']]);
});

test('with two hulls, a call that names none is about no hull', () => {
  const store = twoShips();
  assert.equal(store.caseValue(), null);
  assert.equal(store.view(), null);
  assert.equal(store.state(), null);
  assert.equal(store.getRecord(), null);
  const r = store.apply({ clientMutationId: 'c1', op: { kind: 'SetCarrierState', field: 'case', value: 'I' } }, 'CV_PRIFLY', 'ctl');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'NOT_FOUND');
  assert.match(r.detail, /name the hull: this server has H1, H2/);
  assert.equal(store.appendFlight('fd1').ok, false);
});

test('a hull\'s lanes are its own Facility\'s: each stack feeds its own approaches', () => {
  const store = twoShips();
  for (const fd of ['a1', 'a2', 'a3']) assert.equal(store.appendFlight(fd, { hullId: 'H1' }).ok, true);
  assert.equal(store.appendFlight('b1', { hullId: 'H2' }).ok, true);
  assert.deepEqual(['a1', 'a2', 'a3'].map(fd => store.laneFor(fd, 'H1')), ['S1_A', 'S1_B', 'S1_A']);
  assert.equal(store.laneFor('b1', 'H2'), 'S2_A');
  assert.equal(store.laneFor('b1', 'H1'), null, 'not in that stack');
  assert.equal(store.hullOfFlight('b1'), 'H2');
  assert.equal(store.hullOfFlight('a2'), 'H1');
  assert.equal(store.hullOfFlight('zz'), null);
});

test('one ship\'s Case and stack never touch the other\'s', () => {
  const store = twoShips();
  const caseBefore = store.caseValue('H2');
  const r = store.apply({ clientMutationId: 'c1', hullId: 'H1', op: { kind: 'SetCarrierState', field: 'case', value: caseBefore === 'I' ? 'III' : 'I' } }, 'CV_PRIFLY', 'ctl');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.notEqual(store.caseValue('H1'), caseBefore);
  assert.equal(store.caseValue('H2'), caseBefore);
  store.appendFlight('a1', { hullId: 'H1' });
  assert.equal(store.inStack('a1', 'H1'), true);
  assert.equal(store.inStack('a1', 'H2'), false);
});

test('with one hull, a call that names none is that hull (unique by configuration)', () => {
  const store = new CarrierStore({ hulls: [H1], permission: classPermission(), clock: { now: () => 0 }, lanes: (hullId) => LANES[hullId] });
  assert.equal(store.view().hullId, 'H1');
  assert.equal(store.caseValue(), store.caseValue('H1'));
});

test('the Facility rules answer for their own hull, and afloat is a carrier Facility', async () => {
  const { createEfsp } = require('../src/efsp/index.js');
  const { withPaths, FACILITIES, BOARD, MUTATION_LOG } = await import('./helpers/with-paths.mjs');
  const paths = withPaths('efsp-carrier-per-facility-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG });
  const efsp = createEfsp({ env: paths.env });
  const { buildFacilityRules } = require('../src/efsp/facility-rules.js');
  const stores = { airspaceStore: efsp.airspaceStore, marsaStore: efsp.marsaStore, runwayStatusStore: efsp.runwayStatusStore, carrierStore: efsp.carrierStore };
  const rulesOf = (facilityId) => buildFacilityRules({ facilityId, facilityConfig: efsp.facilityConfig, facilities: new Map(), stores });
  assert.equal(rulesOf('CARRIER').carrierHullId(), 'CVN-72');
  assert.equal(rulesOf('CARRIER').isAfloat(), true);
  assert.equal(rulesOf('INCIRLIK').carrierHullId(), null);
  assert.equal(rulesOf('INCIRLIK').isAfloat(), false);
  assert.equal(rulesOf('INCIRLIK').carrierCase(), null);
  assert.equal(rulesOf('CARRIER').carrierCase(), efsp.carrierStore.caseValue('CVN-72'));
  assert.equal(rulesOf('INCIRLIK').carrierAppendFlight('fd1', {}).ok, false);
});
