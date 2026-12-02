// The authority tables are keyed by role, and createPermission answers for a Position (docs/wip/DES-ROLES.md §4.2,
// docs/wip/ROLES-PLAN-S2.md Task 1): a rule reads the one acting Position's role, so a Position of a new Facility gets
// the role's answers with no edit to any table, and the carrier's two approach lanes share one row.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const permissionModule = require('../src/efsp/permission.js');
const authority = require('../src/efsp/authority/index.js');
const { isRole } = require('../src/efsp/authority/roles.js');
const { OP_KINDS, NON_CREATE_OPS } = require('../src/efsp/authority/op-kinds.js');
const { CARRIER_HANDOFFS } = require('../src/efsp/carrier/handoffs.js');
const { TACTICAL_CAPABILITIES } = require('../src/efsp/authority/positions/tactical.js');
const { CARRIER_CAPABILITIES } = require('../src/efsp/authority/positions/carrier.js');
const { INCIRLIK_CAPABILITIES } = require('../src/efsp/authority/positions/incirlik-military.js');

/** A Facility only in the facility directory: Incirlik's ground roles under new ids. */
function testfield() {
  const roles = { TF_OPS: 'OPS', TF_CD: 'CD', TF_GC: 'GC', TF_LC: 'LC' };
  const ids = Object.keys(roles);
  return {
    facility: 'TESTFIELD', displayOrder: 5, positions: ids,
    positionClasses: { TF_OPS: 'BASOPS', TF_CD: 'MILITARY_ATC', TF_GC: 'MILITARY_ATC', TF_LC: 'MILITARY_ATC' },
    positionRoles: roles, positionLetters: {}, consolidation: {}, handBack: {},
    positionRadars: Object.fromEntries(ids.map(id => [id, []])), hiddenBlocks: {},
    bays: Object.fromEntries(ids.map(id => [id, [{ bayId: `${id.toLowerCase()}-bay`, rackIds: ['r1'] }]])),
    dataOnly: false, standingReleases: [], aitAuthorized: false,
  };
}

const paths = withPaths('efsp-rules-by-role-', FACILITIES);
fs.mkdirSync(paths.file('facilities'), { recursive: true });
fs.writeFileSync(path.join(paths.file('facilities'), 'efsp-facility-testfield.json'), JSON.stringify(testfield()));
const facilityConfig = createFacilityConfig({ env: paths.env });
const permission = permissionModule.createPermission({ classOf: facilityConfig.getPositionClass, directory: permissionModule.directoryOf(facilityConfig) });
const KINDS = [...new Set([...OP_KINDS, 'CreateStrip', 'TOFI', 'HANDOFF', 'ControlRelease', 'TransferStrip', 'SetBlock'])];

test('the fixture Facility is loaded, with its roles', () => {
  assert.deepEqual(facilityConfig.getPositionSet('TESTFIELD'), ['TF_OPS', 'TF_CD', 'TF_GC', 'TF_LC']);
  assert.equal(facilityConfig.roleOf('TF_CD'), 'CD');
});

test('CV_APP1 and CV_APP2 share the CV_APP row: the same op grant, NON_CREATE_OPS', () => {
  for (const k of KINDS) {
    assert.equal(permission.canMutate('CV_APP1', k), permission.canMutate('CV_APP2', k), k);
    assert.equal(permission.canMutate('CV_APP1', k), NON_CREATE_OPS.includes(k), k);
  }
  assert.equal(permission.canActOnState('CV_APP2', 'CV_RECOVERY', 'FINAL_APPROACH'), true);
  assert.equal(permission.canActOnState('CV_APP1', 'CV_RECOVERY', 'BULLSEYE'), true);
  assert.equal(permission.canRecordCarrierHandoff('CV_APP2', 'TRAPPED'), true);
  assert.equal(permission.canRecordCarrierHandoff('CV_APP1', 'TO_APPROACH'), false);
  assert.deepEqual(permission.capabilitiesFor('CV_APP1'), permission.capabilitiesFor('CV_APP2'));
});

/** Every key a role, every listed name a role. */
function assertRoleKeyed(name, table) {
  for (const [k, v] of Object.entries(table)) {
    assert.ok(isRole(k), `${name}: key ${k} is not a role`);
    if (Array.isArray(v)) for (const r of v) assert.ok(isRole(r), `${name}.${k}: ${r} is not a role`);
  }
}
function assertRoleValued(name, table) {
  for (const [k, v] of Object.entries(table)) for (const r of v) assert.ok(isRole(r), `${name}.${k}: ${r} is not a role`);
}

test('every table of the registry is keyed by role and names roles', () => {
  for (const [stripType, byState] of Object.entries(authority.STATE_OWNERS_BY_STRIP_TYPE)) assertRoleValued(`STATE_OWNERS.${stripType}`, byState);
  assertRoleValued('RUNWAY_STATUS_OP_OWNERS', authority.RUNWAY_STATUS_OP_OWNERS);
  assertRoleKeyed('CREATE_STRIP_TYPE_PERMISSIONS', authority.CREATE_STRIP_TYPE_PERMISSIONS);
  assertRoleKeyed('PERMISSIONS', authority.PERMISSIONS);
  assertRoleKeyed('COORDINATION_ACTIONS', authority.COORDINATION_ACTIONS);
  assertRoleKeyed('AIRSPACE_ROWS', authority.AIRSPACE_ROWS);
  assertRoleKeyed('TOFI_COUNTERPARTS', authority.TOFI_COUNTERPARTS);
  for (const w of authority.NON_OWNER_BLOCK_WRITES) for (const r of w.positions) assert.ok(isRole(r), `NON_OWNER_BLOCK_WRITES ${w.blockId}: ${r}`);
  for (const [kind, row] of Object.entries(CARRIER_HANDOFFS)) {
    for (const r of row.from) assert.ok(isRole(r), `${kind}.from: ${r}`);
    if (row.to !== 'SAME') for (const r of row.to) assert.ok(isRole(r), `${kind}.to: ${r}`);
  }
  assertRoleKeyed('TACTICAL_CAPABILITIES', TACTICAL_CAPABILITIES);
  for (const [k, row] of Object.entries(TACTICAL_CAPABILITIES)) {
    for (const r of row.handBackTo || []) assert.ok(isRole(r), `TACTICAL_CAPABILITIES.${k}.handBackTo: ${r}`);
    if (row.tofiAnsweredBy !== null) assert.ok(isRole(row.tofiAnsweredBy), `TACTICAL_CAPABILITIES.${k}.tofiAnsweredBy`);
  }
  assertRoleKeyed('CARRIER_CAPABILITIES', CARRIER_CAPABILITIES);
  assertRoleKeyed('INCIRLIK_CAPABILITIES', INCIRLIK_CAPABILITIES);
  for (const role of authority.registeredRoles()) assert.ok(isRole(role), role);
  for (const stripType of authority.stripTypeNames()) for (const r of authority.creatorsOf(stripType)) assert.ok(isRole(r), r);
});

test('a TESTFIELD Position gets its role\'s answers, with no table naming it', () => {
  assert.equal(permission.canActOnState('TF_CD', 'DEPARTURE', 'PENDING_CLEARANCE'), true);
  assert.equal(permission.canActOnState('TF_CD', 'DEPARTURE', 'TAXI'), false);
  assert.equal(permission.canCreateStripType('TF_OPS', 'DEPARTURE'), true);
  assert.equal(permission.canCreateStripType('TF_GC', 'DEPARTURE'), false);
  assert.equal(permission.canActOnRunwayStatus('TF_LC', 'CloseRunway'), true);
  assert.equal(permission.canActOnRunwayStatus('TF_GC', 'CloseRunway'), false);
  for (const k of KINDS) {
    assert.equal(permission.canMutate('TF_GC', k), permission.canMutate('GC', k), `GC ${k}`);
    assert.equal(permission.canMutate('TF_LC', k), permission.canMutate('LC', k), `LC ${k}`);
  }
  assert.equal(permission.mayActBesideOwner('TF_OPS', { stripType: 'DEPARTURE', state: 'TAXI' }, { kind: 'SetBlock', blockId: '14E' }), true);
  assert.deepEqual(permission.airspaceRowFor('TF_GC'), permission.airspaceRowFor('GC'));
});

test('the lists a predicate returns are Positions, found by role in the owner\'s Facility', () => {
  assert.deepEqual(permission.handBackTargetsFor('JTAC'), ['TAC_C2']);
  assert.deepEqual(permission.tofiAnswerersFor('AIC'), ['TAC_C2']);
  assert.equal(permission.handBackTargetsFor('GC'), null);
  assert.deepEqual(permission.tofiCounterparts('CTR'), [{ facilityId: 'TACTICAL', positionId: 'TAC_C2' }, { facilityId: 'TACTICAL', positionId: 'GCI' }]);
  assert.deepEqual(permission.tofiCounterparts('GCI'), [{ facilityId: 'CENTER', positionId: 'CTR' }]);
  assert.equal(permission.readScopeFor('JTAC'), 'OWNED');
  assert.equal(permission.readScopeFor('AIC'), 'ALL');
});

test('an unknown Position gets no answer from any predicate, and nothing throws', () => {
  const strip = { stripType: 'DEPARTURE', state: 'PROPOSED', ownerPositionId: 'NOPE' };
  for (const k of KINDS) {
    assert.equal(permission.canMutate('NOPE', k), false, k);
    assert.equal(permission.canMutateAction('NOPE', k, 'PROPOSE'), false, k);
    assert.equal(permission.canActOnRunwayStatus('NOPE', k), false, k);
    assert.equal(permission.mayActBesideOwner('NOPE', strip, { kind: k, blockId: '14E' }), false, k);
  }
  assert.equal(permission.canCorrelate('NOPE'), false);
  assert.equal(permission.canDeclareMarsa('NOPE'), false);
  for (const stripType of authority.stripTypeNames()) {
    assert.equal(permission.canCreateStripType('NOPE', stripType), false, stripType);
    for (const state of authority.STATES_BY_STRIP_TYPE[stripType]) assert.equal(permission.canActOnState('NOPE', stripType, state), false, `${stripType} ${state}`);
  }
  assert.deepEqual(permission.tofiCounterparts('NOPE'), []);
  assert.equal(permission.handBackTargetsFor('NOPE'), null);
  assert.deepEqual(permission.tofiAnswerersFor('NOPE'), []);
  assert.equal(permission.canEditCarrierState('NOPE'), false);
  assert.equal(permission.canSequenceMarshalStack('NOPE'), false);
  for (const kind of Object.keys(CARRIER_HANDOFFS)) assert.equal(permission.canRecordCarrierHandoff('NOPE', kind), false, kind);
  assert.equal(permission.canHandOffToFinal('NOPE'), false);
  assert.equal(permission.canRecordFinalCall('NOPE'), false);
  assert.equal(permission.capabilitiesFor('NOPE'), null);
  assert.deepEqual([...permission.opsOf('NOPE')], []);
  assert.deepEqual(permission.airspaceRowFor('NOPE'), { create: null, edit: null, delete: null, use: false });
});

test('D21: every predicate takes one acting Position, never a set', () => {
  const ARITY = {
    canMutate: 2, canMutateAction: 3, canCorrelate: 1, canDeclareMarsa: 1, canCreateStripType: 2, canActOnState: 3,
    canActOnRunwayStatus: 2, mayActBesideOwner: 3, tofiCounterparts: 1, handBackTargetsFor: 1, tofiAnswerersFor: 1,
    readScopeFor: 1, canEditCarrierState: 1, canSequenceMarshalStack: 1, canRecordCarrierHandoff: 2, canHandOffToFinal: 1,
    canRecordFinalCall: 1, capabilitiesFor: 1, airspaceRowFor: 1, opsOf: 1,
  };
  assert.deepEqual(Object.keys(permission).sort(), Object.keys(ARITY).sort());
  for (const [name, n] of Object.entries(ARITY)) assert.ok(permission[name].length <= n, `${name} takes ${permission[name].length} parameters`);
});

test('no predicate is left on the module: they all need the roles', () => {
  for (const name of ['canActOnState', 'canCreateStripType', 'tofiCounterparts', 'canActOnRunwayStatus', 'mayActBesideOwner',
    'handBackTargetsFor', 'tofiAnswererFor', 'readScopeFor', 'canEditCarrierState', 'canSequenceMarshalStack',
    'canRecordCarrierHandoff', 'canHandOffToFinal', 'canRecordFinalCall', 'finalReceiver', 'incirlikPositionsWith']) {
    assert.equal(permissionModule[name], undefined, name);
  }
  assert.throws(() => permissionModule.createPermission({ classOf: () => null }), /directory/);
});

test('DES-ROLES §4.6: LC may act on (drop) a DEPARTURE at HANDED_OFF, and still has no HANDOFF grant', () => {
  assert.equal(permission.canActOnState('LC', 'DEPARTURE', 'HANDED_OFF'), true);
  assert.equal(permission.canActOnState('TF_LC', 'DEPARTURE', 'HANDED_OFF'), true);
  assert.equal(permission.canMutate('LC', 'HANDOFF'), false);
  assert.deepEqual(authority.STATE_OWNERS_BY_STRIP_TYPE.DEPARTURE.HANDED_OFF, ['AP', 'CTR', 'LC']);
});
