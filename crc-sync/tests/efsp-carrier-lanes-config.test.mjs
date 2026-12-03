// The carrier's approach lanes come from configuration (docs/adr/0172 §3, docs/wip/DES-ROLES.md §8b,
// docs/wip/ROLES-PLAN-S2.md Task 4): the carrier file's `receivers.<marshal>.CV_APP.alternate` is the feed order, and
// the Marshal stack feeds it by push ordinal modulo its length, the next staffed lane when one is unstaffed. With the
// shipped two lanes it is today's rotation, unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { classPermission } from './helpers/permission.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { laneFor, assignLanes, nextStaffedLane, validateCarrierHandoff } = require('../src/efsp/carrier/handoffs.js');
const { validateStack, normalizeStack, deriveStack } = require('../src/efsp/carrier/marshal-stack.js');
const { CarrierStore } = require('../src/efsp/carrier-store.js');
const hullConfig = require('../src/efsp/carrier/hull-config.js');

/** A second carrier Facility, only in the facility directory: its own Position ids, the carrier roles, its own lanes. */
function secondCarrier() {
  const roles = { CV2_MARSHAL: 'CV_MARSHAL', CV2_PRIFLY: 'CV_PRIFLY', CV2_APP1: 'CV_APP', CV2_APP2: 'CV_APP', CV2_DEP: 'CV_DEP' };
  const ids = Object.keys(roles);
  return {
    facility: 'CARRIER2', displayOrder: 7, positions: ids,
    positionClasses: Object.fromEntries(ids.map(id => [id, 'MILITARY_ATC'])),
    positionRoles: roles,
    receivers: { CV2_MARSHAL: { CV_APP: { alternate: ['CV2_APP1', 'CV2_APP2'] } } },
    positionLetters: { CV2_MARSHAL: 'V', CV2_PRIFLY: 'P', CV2_APP1: '1', CV2_APP2: '2', CV2_DEP: 'D' }, consolidation: {}, handBack: {},
    positionRadars: Object.fromEntries(ids.map(id => [id, []])), hiddenBlocks: {},
    bays: Object.fromEntries(ids.map(id => [id, [{ bayId: `${id.toLowerCase()}-bay`, rackIds: ['r1'] }]])),
    dataOnly: false, aitAuthorized: false,
  };
}

function load(files = {}) {
  const paths = withPaths('efsp-carrier-lanes-', FACILITIES);
  fs.mkdirSync(paths.file('facilities'), { recursive: true });
  for (const [name, config] of Object.entries(files)) {
    fs.writeFileSync(path.join(paths.file('facilities'), `efsp-facility-${name}.json`), JSON.stringify(config));
  }
  return createFacilityConfig({ env: paths.env });
}

const staffedOnly = (...ids) => (p) => ids.includes(p);

test('two lanes: laneFor alternates by ordinal and falls to the other when one is unstaffed (today\'s table)', () => {
  const lanes = ['A', 'B'];
  const table = [
    // [ordinal, staffed, lane]
    [0, ['A', 'B'], 'A'], [1, ['A', 'B'], 'B'], [2, ['A', 'B'], 'A'], [3, ['A', 'B'], 'B'],
    [0, ['B'], 'B'], [1, ['B'], 'B'], [0, ['A'], 'A'], [1, ['A'], 'A'],
    [0, [], null], [1, [], null],
  ];
  for (const [ordinal, staffed, lane] of table) {
    assert.equal(laneFor(ordinal, { lanes, isStaffed: staffedOnly(...staffed) }), lane, `${ordinal} with ${staffed.join('+') || 'none'}`);
  }
  assert.equal(laneFor(0, { lanes, isStaffed: () => { throw new Error('x'); } }), null, 'never throws');
  assert.equal(laneFor(-1, { lanes }), null);
  assert.equal(laneFor(0, { lanes: [] }), null, 'no lanes configured: no lane');
  assert.equal(laneFor(0), null, 'no lanes given: no lane');
});

test('three lanes: ordinal 4 is B; with B unstaffed the next after it, C; then cyclic', () => {
  const lanes = ['A', 'B', 'C'];
  assert.equal(laneFor(4, { lanes }), 'B');
  assert.equal(laneFor(4, { lanes, isStaffed: staffedOnly('A', 'C') }), 'C');
  assert.equal(laneFor(5, { lanes, isStaffed: staffedOnly('A', 'B') }), 'A', 'C unstaffed: past the end to A');
  assert.equal(laneFor(4, { lanes, isStaffed: staffedOnly('A') }), 'A');
  assert.equal(nextStaffedLane('B', { lanes, isStaffed: staffedOnly('A', 'C') }), 'C');
  assert.equal(nextStaffedLane('C', { lanes, isStaffed: staffedOnly('A', 'C') }), 'A');
  assert.equal(nextStaffedLane('B', { lanes, isStaffed: staffedOnly('B') }), null, 'only itself: none other');
  assert.equal(nextStaffedLane('Z', { lanes }), null, 'a lane outside the list has no next');
  const stack = { stackId: 'MAIN', hullId: 'H', entries: ['a', 'b', 'c', 'd'].map((f, i) => ({ flightDataId: f, stackIndex: i, status: 'HOLDING' })) };
  assert.deepEqual(assignLanes(deriveStack(stack, { caseValue: 'III' }), { lanes }).map(l => l.lane), ['A', 'B', 'C', 'A']);
});

test('a stack entry naming a lane outside the lanes: validateStack refuses it, normalizeStack drops the lane', () => {
  const stack = { stackId: 'MAIN', hullId: 'H', entries: [{ flightDataId: 'a', stackIndex: 0, status: 'HOLDING', lane: 'Z' }] };
  assert.match(validateStack(stack, { lanes: ['A', 'B'] }).detail, /lane must be one of A, B/);
  assert.equal(validateStack({ ...stack, entries: [{ ...stack.entries[0], lane: 'B' }] }, { lanes: ['A', 'B'] }).ok, true);
  assert.equal(validateStack({ ...stack, entries: [{ ...stack.entries[0], lane: 'B' }] }).ok, false, 'no lanes given: no lane is valid');
  const n = normalizeStack(stack, { lanes: ['A', 'B'] }).stack;
  assert.equal(n.entries.length, 1, 'the entry stays');
  assert.equal(n.entries[0].lane, undefined);
  assert.equal(normalizeStack({ ...stack, entries: [{ ...stack.entries[0], lane: 'A' }] }, { lanes: ['A', 'B'] }).stack.entries[0].lane, 'A');
});

test('a carrier store on the shipped config feeds CV_APP1/CV_APP2 exactly as before', () => {
  const config = load();
  const lanes = () => config.feedOrder('CARRIER', ROLES.CV_APP) || [];
  assert.deepEqual(lanes(), ['CV_APP1', 'CV_APP2']);
  const staffed = new Set(['CV_MARSHAL', 'CV_APP1', 'CV_APP2']);
  const store = new CarrierStore({
    hulls: hullConfig.loadHulls(), permission: classPermission(config), clock: { now: () => 0 },
    isStaffed: (p) => staffed.has(p), lanes,
  });
  store.apply({ clientMutationId: 'c', op: { kind: 'SetCarrierState', field: 'recoveryCase', value: 'III' } }, 'CV_PRIFLY', 'p');
  // l17: the lane a flight is told at check-in alternates in push order.
  for (const f of ['f0', 'f1', 'f2']) assert.equal(store.appendFlight(f).ok, true);
  const told = () => store.getRecord().stacks.MAIN.entries.map(e => e.lane);
  assert.deepEqual(told(), ['CV_APP1', 'CV_APP2', 'CV_APP1']);
  assert.deepEqual([store.laneFor('f0'), store.laneFor('f1'), store.laneFor('f2')], ['CV_APP1', 'CV_APP2', 'CV_APP1']);
  // The lane told is unstaffed: the other one; neither staffed: none.
  staffed.delete('CV_APP2');
  assert.equal(store.laneFor('f1'), 'CV_APP1');
  staffed.delete('CV_APP1');
  assert.equal(store.laneFor('f0'), null);
  // A check-in with neither lane staffed is still told the lane the rotation gives (today's fallback).
  assert.equal(store.appendFlight('f3').ok, true);
  assert.equal(told()[3], 'CV_APP2');
  // The view's lanes are the same rotation.
  staffed.add('CV_APP1'); staffed.add('CV_APP2');
  assert.deepEqual(store.view().lanes.MAIN.map(l => l.lane), ['CV_APP1', 'CV_APP2', 'CV_APP1', 'CV_APP2']);
});

test('a carrier store with no lanes configured tells no lane', () => {
  const store = new CarrierStore({ hulls: hullConfig.loadHulls(), permission: classPermission(), clock: { now: () => 0 }, isStaffed: () => true });
  store.apply({ clientMutationId: 'c', op: { kind: 'SetCarrierState', field: 'recoveryCase', value: 'III' } }, 'CV_PRIFLY', 'p');
  assert.equal(store.appendFlight('f0').ok, true);
  assert.equal(store.getRecord().stacks.MAIN.entries[0].lane, undefined);
  assert.equal(store.laneFor('f0'), null);
});

test('TO_APPROACH: to a CV_APP Position of the sender\'s Facility, never PriFly or another ship\'s lane', () => {
  const config = load({ carrier2: secondCarrier() });
  assert.deepEqual(config.feedOrder('CARRIER2', ROLES.CV_APP), ['CV2_APP1', 'CV2_APP2']);
  const v = (from, to) => validateCarrierHandoff('TO_APPROACH', {
    shipCase: 'III', flightCase: 'III', fromPositionId: from, toPositionId: to, roleOf: config.roleOf, facilityOf: config.facilityOf,
  });
  assert.equal(v('CV_MARSHAL', 'CV_APP2').ok, true);
  assert.equal(v('CV_MARSHAL', 'CV_APP1').ok, true);
  assert.match(v('CV_MARSHAL', 'CV_PRIFLY').detail, /goes to CV_APP, not CV_PRIFLY/);
  assert.match(v('CV_MARSHAL', 'CV2_APP1').detail, /goes to a Position of CARRIER, not CV2_APP1/);
  assert.equal(v('CV2_MARSHAL', 'CV2_APP2').ok, true, 'the other ship feeds its own lanes');
  assert.match(v('CV2_MARSHAL', 'CV_APP1').detail, /Position of CARRIER2/);
  assert.throws(() => validateCarrierHandoff('TO_APPROACH', { shipCase: 'III', fromPositionId: 'CV_MARSHAL', toPositionId: 'CV_APP1', roleOf: config.roleOf }), /facilityOf/);
});

test('the Marshal acts beside the owner only on his own ship\'s Strips', () => {
  const config = load({ carrier2: secondCarrier() });
  const permission = classPermission(config);
  const op = { kind: 'CarrierHandoff', transfer: 'RETURN_TO_STACK' };
  const strip = (owner) => ({ stripType: 'CV_RECOVERY', state: 'FINAL_APPROACH', ownerPositionId: owner });
  assert.equal(permission.mayActBesideOwner('CV_MARSHAL', strip('CV_APP2'), op), true);
  assert.equal(permission.mayActBesideOwner('CV2_MARSHAL', strip('CV2_APP1'), op), true);
  assert.equal(permission.mayActBesideOwner('CV2_MARSHAL', strip('CV_APP2'), op), false);
  const abort = { kind: 'CarrierHandoff', transfer: 'ABORT_TO_STACK' };
  const charlie = (owner) => ({ stripType: 'CV_RECOVERY', state: 'SIGNAL_CHARLIE', ownerPositionId: owner });
  assert.equal(permission.mayActBesideOwner('CV_MARSHAL', charlie('CV_PRIFLY'), abort), true);
  assert.equal(permission.mayActBesideOwner('CV_MARSHAL', charlie('CV2_PRIFLY'), abort), false);
});
