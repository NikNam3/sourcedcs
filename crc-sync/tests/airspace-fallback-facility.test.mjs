// The jurisdiction fallback Facility is configuration (DES-ROLES §4.3, ADR 0172 §5): efsp-airspaces.json names it (or
// null), start-up refuses a missing, malformed, unknown, derived or owner-less one, naming the file and the key, and
// `jurisdictionAt` answers outside every area with the fallback Facility's en-route Positions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withPaths } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';
const require = createRequire(import.meta.url);
const fallback = require('../src/efsp/airspace/fallback-facility.js');
const schema = require('../src/efsp/airspace-schema.js');
const { AirspaceStore } = require('../src/efsp/airspace-store.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { DERIVED_FACILITY_IDS } = require('../src/efsp/facility-ranges.js');

const paths = withPaths('airspace-fallback-');
// The kept facility getters' two reads (efsp/kept-facility.js): a tower-only TESTFIELD, a Center-like SECTORS with two
// en-route sectors, the shipped CENTER, and the derived RANGES. Ids here are test data only (ADR 0132).
const ROLES_BY_FACILITY = {
  TESTFIELD: { TF_LC: ROLES.LC, TF_GC: ROLES.GC },
  SECTORS: { CTR_N: ROLES.CTR, CTR_S: ROLES.CTR },
  CENTER: { CTR: ROLES.CTR },
  RANGES: {},
};
const facilityConfig = {
  getFacilityIds: () => Object.keys(ROLES_BY_FACILITY),
  getPositionSet: (f) => Object.keys(ROLES_BY_FACILITY[f] || {}),
  positionsWithRole: (f, role) => Object.entries(ROLES_BY_FACILITY[f] || {}).filter(([, r]) => r === role).map(([p]) => p),
};
const DERIVED = [...DERIVED_FACILITY_IDS];

const fileWith = (name, text) => { const f = paths.file(name); fs.writeFileSync(f, text); return f; };
const load = (file) => fallback.loadFallbackFacility({ paths: { read: file }, facilityConfig, derivedIds: DERIVED });

test('a missing fallbackFacility stops start-up, naming the file and the key', () => {
  const f = fileWith('missing.json', JSON.stringify({ Syria: [] }));
  assert.throws(() => load(f), (e) => e.message.includes(f) && /fallbackFacility/.test(e.message));
});

for (const [label, value, why] of [['a number', 3, /Facility id or null/], ['an unknown Facility', 'NOPE', /NOPE is not a configured Facility/],
  ['the derived RANGES', 'RANGES', /RANGES is derived/], ['a Facility with no CTR-role Position', 'TESTFIELD', /TESTFIELD has no Position.*CTR/]]) {
  test(`${label} as fallbackFacility stops start-up, naming the file and the key`, () => {
    const f = fileWith(`bad-${label.replace(/\W/g, '')}.json`, JSON.stringify({ fallbackFacility: value }));
    assert.throws(() => load(f), (e) => e.message.includes(f) && /fallbackFacility/.test(e.message) && why.test(e.message));
  });
}

test('null and the shipped CENTER are accepted', () => {
  assert.equal(load(fileWith('null.json', airspaceFile({ fallbackFacility: null, theaters: {} }))), null);
  assert.equal(load(fileWith('center.json', airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }))), 'CENTER');
  assert.equal(load(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'config', 'efsp-airspaces.json')), 'CENTER');
});

test('the standing list skips the key and still returns the theater map', () => {
  const f = fileWith('list.json', airspaceFile({ fallbackFacility: 'CENTER', theaters: { Test: [] } }));
  assert.deepEqual(schema.loadStandingList({ paths: { read: f } }), { Test: [] });
});

test('the owners are the fallback Facility\'s CTR-role Positions', () => {
  assert.deepEqual(fallback.fallbackOwners('SECTORS', facilityConfig), ['CTR_N', 'CTR_S']);
  assert.deepEqual(fallback.fallbackOwners('CENTER', facilityConfig), ['CTR']);
  assert.deepEqual(fallback.fallbackOwners(null, facilityConfig), []);
});

const lookup = {
  hasFacility: (id) => facilityConfig.getFacilityIds().includes(id),
  positionsOf: (id) => (facilityConfig.getFacilityIds().includes(id) ? facilityConfig.getPositionSet(id) : []),
  facilityOfPosition: () => null,
};
const storeWith = (id) => new AirspaceStore({ currentTheater: () => 'Test', facilityLookup: lookup,
  fallbackFacilityId: id, fallbackOwners: () => fallback.fallbackOwners(id, facilityConfig) });
const OUTSIDE = { lat: 10, lon: 10, altFt: 5000 };

test('outside every area: two CTR sectors both own it; null answers nobody; shipped answers CENTER/[CTR]', () => {
  const two = storeWith('SECTORS').jurisdictionAt(OUTSIDE);
  assert.equal(two.facilityId, 'SECTORS');
  assert.deepEqual(two.positionIds, ['CTR_N', 'CTR_S']);
  assert.equal(two.fallback, true);
  assert.equal(storeWith(null).jurisdictionAt(OUTSIDE), null);
  const shipped = storeWith('CENTER').jurisdictionAt(OUTSIDE);
  assert.deepEqual({ facilityId: shipped.facilityId, positionIds: shipped.positionIds, fallback: shipped.fallback, airspaceId: shipped.airspaceId },
    { facilityId: 'CENTER', positionIds: ['CTR'], fallback: true, airspaceId: null });
});

test('the store refuses to be built without naming the fallback (null is a value)', () => {
  assert.throws(() => new AirspaceStore({ facilityLookup: lookup }), /fallbackFacilityId/);
  assert.doesNotThrow(() => new AirspaceStore({ facilityLookup: lookup, fallbackFacilityId: null }));
});
