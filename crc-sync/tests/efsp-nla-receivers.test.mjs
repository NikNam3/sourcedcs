// The NLA hands to the receiver configuration names (docs/adr/0172 §3, docs/wip/ROLES-PLAN-S2.md Task 3): a strip-type
// family names the receiving ROLE, `ctx.receiverFor(role)` answers the Position from the Strip's Facility and owner, a
// `receivers` list is the controller's pick (`transferChoices`, InvokeNla's `toPositionId`), and nothing is ever the
// first one found. The final controller's Landed and Missed approach resolve their receiver the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { shippedNlaCtx, nlaCtxFrom } from './helpers/nla-ctx.mjs';
import { crew, act, mustAct, steppedWallClock, lapseNlaGuard, DEPARTURE_FLIGHT_DATA } from './helpers/efsp-scenario.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const nla = require('../src/efsp/nla.js');
const authority = require('../src/efsp/authority/index.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { CARRIER_HANDOFFS } = require('../src/efsp/carrier/handoffs.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { REFUSAL_CODES } = require('../src/efsp/refusal-codes.js');
const finalCall = require('../src/efsp/board/ops/final-call.js');

const NOW = Date.UTC(2016, 5, 21, 2, 40);
const FLIGHT_DATA = {
  identity: { beaconAssigned: '1234' },
  filed: { route: 'DCT', requestedAltitude: '250', departureAirport: 'LTAG', destinationAirport: 'LTAC' },
  assigned: { departureRelease: 'RELEASED', releaseTimeUtc: null, voidTimeUtc: null, voidDeadlineUtc: null },
};

const LETTERS = { OPS: 'O', CD: 'D', GC: 'G', LC: 'T', AP: 'A', PAR: 'P', CTR: 'C', TAC_C2: 'M', AIC: 'M', GCI: 'M', JTAC: 'M', CV_MARSHAL: 'V', CV_PRIFLY: 'P', CV_APP: 'A', CV_DEP: 'D' };

/** A fixture Facility only in the facility directory; `bays` per Position, `receivers` when given. */
function fixture(facility, displayOrder, roles, bays, receivers) {
  const ids = Object.keys(roles);
  const classes = Object.fromEntries(ids.map(id => [id, roles[id] === 'OPS' ? 'BASOPS' : 'MILITARY_ATC']));
  const config = {
    facility, displayOrder, positions: ids, positionClasses: classes, positionRoles: roles, positionLetters: Object.fromEntries(ids.map(id => [id, LETTERS[roles[id]] || 'X'])),
    consolidation: {}, handBack: {}, positionRadars: Object.fromEntries(ids.map(id => [id, []])), hiddenBlocks: {},
    bays: Object.fromEntries(ids.map(id => [id, bays[id] || [{ bayId: `${id.toLowerCase()}-bay`, rackIds: ['r1'] }]])),
    dataOnly: false, aitAuthorized: false,
  };
  if (receivers) config.receivers = receivers;
  return config;
}
const bay = (bayId, impliesState) => ({ bayId, rackIds: ['main'], ...(impliesState ? { impliesState } : {}) });

/** Incirlik's ground roles under new ids, and no AP: the hand-off after DEPARTED is the cross-Facility step (slice 4). */
const TESTFIELD = fixture('TESTFIELD', 5, { TF_OPS: 'OPS', TF_CD: 'CD', TF_GC: 'GC', TF_LC: 'LC' }, {});
/** Two Positions of role GC; both senders of a GC transfer list both: the controller's pick. */
const PICK = ['T2_GC1', 'T2_GC2'];
const TWOGC = fixture('TWOGC', 6, { T2_OPS: 'OPS', T2_CD: 'CD', T2_GC1: 'GC', T2_GC2: 'GC', T2_LC: 'LC' }, {
  T2_OPS: [bay('t2-ops-proposed', 'PROPOSED')],
  T2_CD: [bay('t2-cd-pending', 'PENDING_CLEARANCE'), bay('t2-cd-cleared', 'CLEARED')],
  T2_GC1: [bay('t2-gc1-pushback', 'READY')],
  T2_GC2: [bay('t2-gc2-pushback', 'READY')],
  T2_LC: [bay('t2-lc-queue', 'RUNWAY_QUEUE')],
}, { T2_CD: { GC: PICK }, T2_LC: { GC: PICK } });

const paths = withPaths('efsp-nla-receivers-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
fs.mkdirSync(paths.file('facilities'), { recursive: true });
for (const config of [TESTFIELD, TWOGC]) {
  fs.writeFileSync(path.join(paths.file('facilities'), `efsp-facility-${config.facility.toLowerCase()}.json`), JSON.stringify(config));
}
fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
const facilityConfig = createFacilityConfig({ env: paths.env });
const everyoneStaffed = { isStaffed: () => true, consolidatedAt: () => null };

test('every family asks receiverFor only for its transfersTo role of the state, or a carrier handoff beside the NLA', () => {
  for (const stripType of authority.stripTypeNames()) {
    const family = authority.stripTypeFamily(stripType);
    for (const state of family.states) {
      for (const staffed of [true, false]) {
        for (const carrierCase of ['I', 'III']) {
          const asked = [];
          const ctx = {
            isStaffed: () => staffed, consolidatedAt: () => null,
            receiverFor: (role) => { asked.push(role); return { positionId: `P_${role}` }; },
            carrierCase: () => carrierCase, carrierCaseOf: () => carrierCase, carrierLaneFor: () => (staffed ? 'LANE' : null),
          };
          const r = nla.computeNla({ stripType, state, stripId: 's', flightDataId: 'f' }, FLIGHT_DATA, NOW, ctx);
          const allowed = new Set([family.transfersTo && family.transfersTo[state]].filter(Boolean));
          for (const a of (r && r.also) || []) {
            const row = a.carrierHandoff && CARRIER_HANDOFFS[a.carrierHandoff];
            if (row && Array.isArray(row.to)) row.to.forEach(role => allowed.add(role));
          }
          for (const role of asked) assert.ok(allowed.has(role), `${stripType} ${state} (staffed ${staffed}, Case ${carrierCase}) asked for ${role}`);
          if (r && r.transferTo && family.transfersTo && family.transfersTo[state]) {
            assert.equal(r.transferTo, `P_${family.transfersTo[state]}`, `${stripType} ${state}: the receiver it was given`);
          }
        }
      }
    }
  }
});

test('shipped Incirlik: OPS hands a PROPOSED departure to CD when CD is present, else it is inhibited (today\'s answers)', () => {
  const strip = { stripType: 'DEPARTURE', state: 'PROPOSED' };
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, shippedNlaCtx('INCIRLIK', 'OPS', { isStaffed: (p) => p === 'CD' })),
    { toState: 'PENDING_CLEARANCE', transferTo: 'CD' });
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, shippedNlaCtx('INCIRLIK', 'OPS', { isStaffed: () => false, consolidatedAt: () => null })),
    { inhibited: 'no receiving Position present', transferTargets: ['CD'] });
});

test('a departure whose owner already has the role stays with it, no receiver asked; one at CD goes to the GC', () => {
  const strip = { stripType: 'DEPARTURE', state: 'CLEARED' };
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, shippedNlaCtx('INCIRLIK', 'GC', everyoneStaffed)), { toState: 'READY', transferTo: 'GC' });
  // TWOGC: a GC needs no receivers entry to keep its own Strip (Task 2 leaves it out of the senders), and stays itself
  const kept = nlaCtxFrom(facilityConfig, 'TWOGC', 'T2_GC2', { ...everyoneStaffed, receiverFor: () => assert.fail('a kept Strip asks no receiver') });
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, kept), { toState: 'READY', transferTo: 'T2_GC2' });
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, nlaCtxFrom(facilityConfig, 'TWOGC', 'T2_CD', everyoneStaffed)),
    { toState: 'READY', transferTo: null, transferChoices: PICK });
});

test('TESTFIELD: a departure walks PROPOSED to DEPARTED by NLA through its own Positions; DEPARTED inhibits (no AP role)', () => {
  let strip = { stripType: 'DEPARTURE', state: 'PROPOSED', ownerPositionId: 'TF_OPS' };
  const owners = [];
  for (let i = 0; i < 20 && strip.state !== 'DEPARTED'; i++) {
    const r = nla.computeNla(strip, FLIGHT_DATA, NOW, nlaCtxFrom(facilityConfig, 'TESTFIELD', strip.ownerPositionId, everyoneStaffed));
    assert.ok(r && r.toState, `${strip.state}: ${JSON.stringify(r)}`);
    if (r.transferTo !== undefined) {
      assert.ok(r.transferTo.startsWith('TF_'), `${strip.state} hands to ${r.transferTo}`);
      owners.push(r.transferTo);
    }
    strip = { ...strip, state: r.toState, ownerPositionId: r.transferTo || strip.ownerPositionId };
  }
  assert.equal(strip.state, 'DEPARTED');
  assert.deepEqual(owners, ['TF_CD', 'TF_GC', 'TF_LC']);
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, nlaCtxFrom(facilityConfig, 'TESTFIELD', 'TF_LC', everyoneStaffed)),
    { inhibited: 'no receiving Position present' });
});

test('TWOGC: CLEARED offers the pick, only of the GCs present', () => {
  const strip = { stripType: 'DEPARTURE', state: 'CLEARED' };
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, nlaCtxFrom(facilityConfig, 'TWOGC', 'T2_CD', everyoneStaffed)),
    { toState: 'READY', transferTo: null, transferChoices: PICK });
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, nlaCtxFrom(facilityConfig, 'TWOGC', 'T2_CD', { isStaffed: (p) => p === 'T2_GC2', consolidatedAt: () => null })),
    { toState: 'READY', transferTo: null, transferChoices: ['T2_GC2'] });
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, nlaCtxFrom(facilityConfig, 'TWOGC', 'T2_CD', { isStaffed: () => false, consolidatedAt: () => null })),
    { inhibited: 'no receiving Position present', transferTargets: PICK }, 'both GCs unstaffed: the press names both');
});

test('an inhibited NLA names its would-be receivers: DEPARTED with AP unstaffed names AP (DES-ROLES §4.7)', () => {
  const unstaffed = { isStaffed: () => false, consolidatedAt: () => null };
  assert.deepEqual(nla.computeNla({ stripType: 'DEPARTURE', state: 'DEPARTED' }, FLIGHT_DATA, NOW, shippedNlaCtx('INCIRLIK', 'LC', unstaffed)),
    { inhibited: 'no receiving Position present', transferTargets: ['AP'] });
  // A Facility with no Position of the role names nobody (TESTFIELD's DEPARTED is the cross-Facility step, handoffTo).
  const noGc = nla.computeNla({ stripType: 'DEPARTURE', state: 'CLEARED' }, FLIGHT_DATA, NOW,
    { ...unstaffed, facilityId: 'X', ownerPositionId: 'X_CD', ownerRole: ROLES.CD, receiverFor: () => null });
  assert.deepEqual(noGc, { inhibited: 'no receiving Position present', transferTargets: [] });
});

test('the inhibited status on a Board carries transferTargets', async () => {
  const { createEfsp } = require('../src/efsp/index.js');
  const wallClock = steppedWallClock();
  const efsp = createEfsp({ env: paths.env, facilityConfig, wallClock });
  const c = crew(efsp, { T2_OPS: 'TWOGC', T2_CD: 'TWOGC' });
  let s = mustAct(efsp, c.T2_OPS, 'T2_OPS', null, { kind: 'CreateStrip', bayId: 't2-ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { ...DEPARTURE_FLIGHT_DATA, callsign: 'PICK2' } });
  s = mustAct(efsp, c.T2_OPS, 'T2_OPS', s, { kind: 'InvokeNla' });
  await lapseNlaGuard(wallClock);
  s = mustAct(efsp, c.T2_CD, 'T2_CD', s, { kind: 'InvokeNla' });
  assert.equal(s.state, 'CLEARED');
  assert.deepEqual(efsp.boardStoreFor('TWOGC').nlaStatusFor(s), { inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', transferTargets: PICK });
});

test('TWOGC through a Board: InvokeNla needs the pick, refuses one outside the list, and hands to the one named', async () => {
  for (const code of ['RECEIVER_REQUIRED', 'NOT_A_RECEIVER']) assert.ok(REFUSAL_CODES.includes(code), code);
  const { createEfsp } = require('../src/efsp/index.js');
  const wallClock = steppedWallClock();
  const efsp = createEfsp({ env: paths.env, facilityConfig, wallClock });
  const c = crew(efsp, { T2_OPS: 'TWOGC', T2_CD: 'TWOGC', T2_GC1: 'TWOGC', T2_GC2: 'TWOGC', T2_LC: 'TWOGC' });
  let s = mustAct(efsp, c.T2_OPS, 'T2_OPS', null, { kind: 'CreateStrip', bayId: 't2-ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { ...DEPARTURE_FLIGHT_DATA, callsign: 'PICK1' } });
  s = mustAct(efsp, c.T2_OPS, 'T2_OPS', s, { kind: 'InvokeNla' });
  assert.equal(s.ownerPositionId, 'T2_CD', 'one CD: no pick');
  await lapseNlaGuard(wallClock);
  s = mustAct(efsp, c.T2_CD, 'T2_CD', s, { kind: 'InvokeNla' });
  assert.equal(s.state, 'CLEARED');
  assert.deepEqual(efsp.boardStoreFor('TWOGC').nlaStatusFor(s), { toState: 'READY', transferChoices: PICK }, 'the advisory offers the pick');

  await lapseNlaGuard(wallClock);
  const none = act(efsp, c.T2_CD, 'T2_CD', s, { kind: 'InvokeNla' });
  assert.equal(none.ok, false);
  assert.equal(none.reason, 'RECEIVER_REQUIRED');
  assert.match(none.detail, /T2_GC1, T2_GC2/);
  const outside = act(efsp, c.T2_CD, 'T2_CD', s, { kind: 'InvokeNla', toPositionId: 'T2_LC' });
  assert.equal(outside.reason, 'NOT_A_RECEIVER');
  assert.match(outside.detail, /T2_LC is not one of T2_GC1, T2_GC2/);
  const picked = mustAct(efsp, c.T2_CD, 'T2_CD', s, { kind: 'InvokeNla', toPositionId: 'T2_GC2' });
  assert.equal(picked.ownerPositionId, 'T2_GC2');
  assert.equal(picked.state, 'READY');
  assert.equal(picked.bayId, 't2-gc2-pushback');
});

test('an ARRIVAL INBOUND held at CENTER is the cross-Facility HANDOFF (no LC there); at Incirlik it goes to LC', () => {
  const strip = { stripType: 'ARRIVAL', state: 'INBOUND' };
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, shippedNlaCtx('CENTER', 'CTR', everyoneStaffed)),
    { inhibited: 'cross-Facility HANDOFF required — use Coordinate' });
  assert.deepEqual(nla.computeNla(strip, FLIGHT_DATA, NOW, shippedNlaCtx('INCIRLIK', 'AP', { isStaffed: (p) => p === 'LC', consolidatedAt: () => null })),
    { toState: 'HANDED_TO_TOWER', transferTo: 'LC' });
});

/** final-call.js's apply over a stub Board: what TransferStrip it would run, or its refusal. */
function finalCallWith(receiverFor, op) {
  const runs = [];
  const ctx = {
    rules: { facilityId: 'TWOGC', receiverFor, isAfloat: () => false },
    nlaPrecheck: () => null,
    placement: { transferTargetFor: (positionId, toState) => ({ bay: { bayId: `${positionId}-${toState}`, impliesState: toState }, rackId: 'main' }) },
    run: (kind, strip, args) => { runs.push({ kind, ...args }); return { ok: true, strip }; },
  };
  const strip = { stripId: 's1', stripType: 'FINAL', state: 'ON_FINAL', ownerPositionId: 'T2_PAR' };
  const r = finalCall.apply(ctx, strip, op, { by: 'x' });
  return { r, runs };
}

test('Landed and Missed approach hand to the Facility\'s receiver of GC and AP, with the pick, never a first one', () => {
  const asked = [];
  const one = finalCallWith((from, role) => { asked.push([from, role]); return { positionId: `T2_${role}` }; }, { call: 'LANDED' });
  assert.equal(one.r.ok, true);
  assert.deepEqual(one.runs, [{ kind: 'TransferStrip', toPositionId: 'T2_GC', bayId: 'T2_GC-TAXI_IN', rackId: 'main' }]);
  finalCallWith((from, role) => { asked.push([from, role]); return { positionId: `T2_${role}` }; }, { call: 'MISSED_APPROACH' });
  assert.deepEqual(asked, [['T2_PAR', ROLES.GC], ['T2_PAR', ROLES.AP]], 'from the Strip\'s owner, by role');

  const choices = () => ({ choices: PICK });
  assert.equal(finalCallWith(choices, { call: 'LANDED' }).r.reason, 'RECEIVER_REQUIRED');
  assert.equal(finalCallWith(choices, { call: 'LANDED', toPositionId: 'T2_LC' }).r.reason, 'NOT_A_RECEIVER');
  const picked = finalCallWith(choices, { call: 'LANDED', toPositionId: 'T2_GC1' });
  assert.equal(picked.runs[0].toPositionId, 'T2_GC1');

  const none = finalCallWith(() => null, { call: 'LANDED' });
  assert.equal(none.r.ok, false);
  assert.equal(none.r.reason, 'NO_RECEIVING_POSITION');
  assert.deepEqual(none.runs, []);
});
