// Who gets a filed plan (DES-V26 §3.1): `planFields` per facility file, exactly one "*" catch-all, and the Position
// in the receiving Facility (own tower field: OPS, else CD; any other field: a pickup at AP, else CTR).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validatePlanKeys, checkPlanFieldsAcross } = require('../src/efsp/facility-schema-plans.js');
const { validateFacilityConfig } = require('../src/efsp/facility-schema.js');
const { createPlanRouting } = require('../src/efsp/plan-post/plan-routing.js');
const { createFacilityDirectory } = require('../src/efsp/facility-directory.js');
const { ROLES } = require('../src/efsp/authority/roles.js');

const CONFIG = new URL('../config/', import.meta.url).pathname;
const shippedFiles = fs.readdirSync(CONFIG).filter(f => /^efsp-facility-.*\.json$/.test(f))
  .map(f => ({ file: CONFIG + f, config: JSON.parse(fs.readFileSync(CONFIG + f, 'utf8')) }));
const shipped = (id) => structuredClone(shippedFiles.find(f => f.config.facility === id).config);

// ── validatePlanKeys ──

test('validatePlanKeys: ICAO codes, ship names and "*" are fields; lead and purge are 1-1440 minutes', () => {
  assert.equal(validatePlanKeys({}), null);
  assert.equal(validatePlanKeys({ planFields: ['LTAG', 'CVN-72', '*'], planPostLeadMin: 1, planPurgeMin: 1440 }), null);
  assert.equal(validatePlanKeys({ planFields: [] }), null);
  assert.equal(validatePlanKeys({ planFields: ['X'.repeat(32), 'USS TARAWA', 'CV_2'] }), null);
  assert.match(String(validatePlanKeys({ planFields: ['LTAG', 'ltah'] })), /planFields "ltah" is not a field/);
  assert.match(String(validatePlanKeys({ planFields: ['CVN-72', 'Cvn-72'] })), /planFields "Cvn-72"/);
  assert.equal(validatePlanKeys({ planFields: ['LTAG', '*', 'LTAG'] }), 'planFields names "LTAG" twice');
  assert.equal(validatePlanKeys({ planFields: ['*', '*'] }), 'planFields names "*" twice');
  for (const planFields of ['LTAG', [''], [7], ['X'.repeat(33)], ['LTAG', 'LTAG'], [null], [' LTAG'], ['**']]) {
    const problem = validatePlanKeys({ planFields });
    assert.match(String(problem), /planFields/, JSON.stringify(planFields));
  }
  for (const key of ['planPostLeadMin', 'planPurgeMin']) {
    for (const v of [0, 1441, 1.5, '45', null]) {
      assert.match(String(validatePlanKeys({ [key]: v })), new RegExp(key), `${key} ${v}`);
    }
  }
});

test('validateFacilityConfig refuses a malformed planFields', () => {
  const bad = shipped('CENTER'); bad.planFields = ['*', ''];
  const r = validateFacilityConfig(bad);
  assert.equal(r.ok, false);
  assert.match(r.detail, /planFields/);
  assert.equal(validateFacilityConfig(shipped('CENTER')).ok, true);
});

// ── checkPlanFieldsAcross ──

const approach = (planFields) => ({ facility: 'APPROACH', positions: ['X_AP'], positionRoles: { X_AP: 'AP' }, planFields });

test('checkPlanFieldsAcross: the shipped files are fine', () => {
  assert.equal(checkPlanFieldsAcross(shippedFiles), null);
});

test('checkPlanFieldsAcross: a field in two files, two "*", or a field with no "*"', () => {
  const inc = { file: 'inc.json', config: shipped('INCIRLIK') };
  const ctr = { file: 'ctr.json', config: shipped('CENTER') };
  assert.equal(checkPlanFieldsAcross([{ file: 'app.json', config: approach(['LTAG']) }, inc, ctr]),
    'planFields LTAG is in both app.json and inc.json');
  assert.match(String(checkPlanFieldsAcross([inc, ctr, { file: 'app.json', config: approach(['*']) }])),
    /planFields "\*" is in both ctr\.json and app\.json/);
  assert.match(String(checkPlanFieldsAcross([inc])), /LTAG.*inc\.json.*"\*"/);
  // nothing received, nothing needed
  assert.equal(checkPlanFieldsAcross([ctr]), null);
  assert.equal(checkPlanFieldsAcross([{ file: 'g.json', config: { facility: 'G', positionRoles: { G_LC: 'LC' } } }]), null);
});

// ── routeField ──

function routing(configs) {
  const map = new Map(configs.map(c => [c.facility, c]));
  const dir = createFacilityDirectory(map);
  return createPlanRouting({
    getFacilityIds: () => [...map.keys()],
    getFacilityConfig: (id) => map.get(id),
    positionsWithRole: dir.positionsWithRole,
    hasRole: dir.hasRole,
  });
}

const opsOf = (cfg) => Object.keys(cfg.positionRoles).find(id => cfg.positionRoles[id] === ROLES.OPS);
const firstWith = (cfg, role) => cfg.positions.find(id => cfg.positionRoles[id] === role);

test('routeField: the own tower field goes to OPS, with the default lead and purge', () => {
  const inc = shipped('INCIRLIK');
  const r = routing([inc, shipped('CENTER')]);
  assert.deepEqual(r.routeField('LTAG'), {
    facilityId: 'INCIRLIK', role: ROLES.OPS, pickup: false, positionId: opsOf(inc), leadMin: 45, purgeMin: 120,
  });
});

test('routeField: no OPS, the own field goes to CD', () => {
  const inc = shipped('INCIRLIK');
  const ops = opsOf(inc);
  inc.positions = inc.positions.filter(p => p !== ops);
  delete inc.positionRoles[ops];
  const got = routing([inc, shipped('CENTER')]).routeField('LTAG');
  assert.equal(got.role, ROLES.CD);
  assert.equal(got.positionId, firstWith(inc, ROLES.CD));
  assert.equal(got.pickup, false);
});

test('routeField: another field is a pickup at the "*" Facility (CTR), ZZZZ too', () => {
  const ctr = shipped('CENTER');
  const r = routing([shipped('INCIRLIK'), ctr]);
  for (const field of ['OLAA', 'ZZZZ']) {
    assert.deepEqual(r.routeField(field), {
      facilityId: 'CENTER', role: ROLES.CTR, pickup: true, positionId: firstWith(ctr, ROLES.CTR), leadMin: 45, purgeMin: 120,
    }, field);
  }
});

test('routeField: an approach file naming a satellite field gets it as a pickup at AP; its own lead applies', () => {
  const app = { ...approach(['LTAH']), planPostLeadMin: 30 };
  const r = routing([shipped('INCIRLIK'), shipped('CENTER'), app]);
  assert.deepEqual(r.routeField('LTAH'), {
    facilityId: 'APPROACH', role: ROLES.AP, pickup: true, positionId: 'X_AP', leadMin: 30, purgeMin: 120,
  });
});

test('routeField: a receiving Facility with no Position for the kind, or no Facility at all, is null', () => {
  assert.equal(routing([shipped('INCIRLIK')]).routeField('OLAA'), null);
  const noOne = { facility: 'EMPTY', positions: ['E_GC'], positionRoles: { E_GC: 'GC' }, planFields: ['*'] };
  assert.equal(routing([noOne]).routeField('OLAA'), null);
});

test('centerFacility({ catchAll }) is a valid "*" file for a fixture set without the shipped CENTER', async () => {
  const { centerFacility } = await import('./helpers/fixture-facilities.mjs');
  const c2 = centerFacility('CENTER2', 'CTR2', 6, { catchAll: true });
  assert.equal(validateFacilityConfig(c2).ok, true);
  assert.equal(checkPlanFieldsAcross([{ file: 'inc.json', config: shipped('INCIRLIK') }, { file: 'c2.json', config: c2 }]), null);
  assert.equal(centerFacility('CENTER2', 'CTR2', 6).planFields, undefined);
});
