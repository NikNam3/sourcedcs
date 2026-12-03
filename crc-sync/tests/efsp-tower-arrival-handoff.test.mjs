// A tower takes Center's arrival (the human's ruling 2026-12-03, ROLES-S6-S7-QUESTIONS proof lane item 2 (c)): at a
// field with a tower and no approach control, the Center provides approach control and hands the ARRIVAL to the tower
// (FAA JO 7110.65 / 7210.3; the transfer point is the letter of agreement's, `arrivalFrom` here). LC holds a HANDOFF
// narrowed to the receiver's actions (ACCEPT, REJECT, CHECKED_IN; ControlRelease REQUEST), and the replica lands at
// HANDED_TO_TOWER, LC's own state. Through handleMessage, against the shipped files plus TESTFIELD, whose file names
// CTR in TF_LC's arrivalFrom; TESTFIELD's control zone (TF_LC, TF_GC) is the jurisdiction area control settles at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { testfield, departureBays, writeFacility, walkToDeparted } from './helpers/fixture-facilities.mjs';
import { crew, act, mustAct, steppedWallClock, lapseNlaGuard } from './helpers/efsp-scenario.mjs';
import { giveFrequencies } from './helpers/frequency-answer.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { handoffTargetsOf } = require('../src/efsp/facility-rules.js');

const TF = ['TF_OPS', 'TF_CD', 'TF_GC', 'TF_LC'];
const bay = (bayId, extra) => ({ bayId, rackIds: ['main'], ...extra });

/** TESTFIELD with departure Bays, the tower's arrival Bays and a Coordination Bay, GC's taxi-in; CTR in TF_LC's arrivalFrom. */
function towerField(overrides = {}) {
  const bays = departureBays('TF');
  bays.TF_LC.push(bay('tf-lc-arrivals', { impliesState: 'HANDED_TO_TOWER' }), bay('tf-lc-pattern', { impliesState: 'TRAFFIC_PATTERN' }),
    bay('tf-lc-final', { impliesState: 'FINAL' }), bay('tf-lc-landed', { impliesState: 'LANDED' }), bay('tf-lc-coordination', { view: 'coordination' }));
  bays.TF_GC.push(bay('tf-gc-taxi-in', { impliesState: 'TAXI_IN' }));
  return testfield({ bays, arrivalFrom: { TF_LC: ['CTR'] }, ...overrides });
}

// TESTFIELD's control zone, far from Incirlik: 5 nm SFC-3000 round 36.0N 37.0E, the tower's (and GC's) airspace.
const TF_CZ = {
  airspaceId: 'TF-CZ', name: 'TESTFIELD control zone', kind: 'JURISDICTION', controllingFacilityId: 'TESTFIELD', controllingPositionId: 'TF_LC',
  ownerPositionIds: ['TF_LC', 'TF_GC'], airspaceClass: 'D', altLowerFt: null, altUpperFt: 3000,
  geometry: { source: 'CIRCLE', centre: { lat: 36.0, lon: 37.0 }, radiusNm: 5 },
};
const OUTSIDE = { lat: 36.5, lon: 37.0, altFt: 9000 };  // 30 nm north: CENTER's
const IN_CZ = { lat: 36.02, lon: 37.0, altFt: 1500 };   // inside the zone

function world({ staffed = { ...Object.fromEntries(TF.map(id => [id, 'TESTFIELD'])), CTR: 'CENTER' }, field = towerField() } = {}) {
  const paths = withPaths('efsp-tower-arrival-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: { Syria: [TF_CZ] } }));
  writeFacility(paths.file('facilities'), field);
  const wallClock = steppedWallClock();
  const positions = new Map();
  const facilityConfig = createFacilityConfig({ env: paths.env });
  const efsp = createEfsp({ env: paths.env, facilityConfig, wallClock, currentTheater: () => 'Syria', locateTrack: (id) => positions.get(id) || null });
  giveFrequencies(efsp);
  return { efsp, facilityConfig, c: crew(efsp, staffed), wallClock, place: (id, where) => positions.set(id, where) };
}

const ARRIVAL_FLIGHT_DATA = { callsign: 'TWR1', aircraftType: 'C130', wakeCategory: 'M', originAirport: 'LTAC' };
const proposeTo = (released) => ({ kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'TESTFIELD', toPositionId: 'TF_LC', ...(released === undefined ? {} : { released }) });
const ACCEPT = { kind: 'HANDOFF', action: 'ACCEPT' };
const CHECK_IN = { kind: 'HANDOFF', action: 'CHECKED_IN' };

/** CTR's ARRIVAL at INBOUND, proposed to TF_LC; `T()` CTR's Strip, `R()` the tower's replica, as they are now. */
function proposed(w, callsign, { released } = {}) {
  const enroute = mustAct(w.efsp, w.c.CTR, 'CTR', null, {
    kind: 'CreateStrip', bayId: 'ctr-enroute', rackId: 'main', stripType: 'ARRIVAL', flightData: { ...ARRIVAL_FLIGHT_DATA, callsign },
  });
  const sent = mustAct(w.efsp, w.c.CTR, 'CTR', enroute, proposeTo(released));
  return {
    flightDataId: enroute.flightDataId,
    T: () => w.efsp.boardStoreFor('CENTER').getStrip(enroute.stripId),
    R: () => w.efsp.boardStoreFor('TESTFIELD').getStrip(sent.coordination.peerStripId),
  };
}
const asLc = (w, ex, op) => act(w.efsp, w.c.TF_LC, 'TF_LC', ex.R(), op);
const mustLc = (w, ex, op) => mustAct(w.efsp, w.c.TF_LC, 'TF_LC', ex.R(), op);

test('the file starts, and the topology offers CTR\'s ARRIVAL to TF_LC (handoffTargets and the snapshot\'s receives agree)', () => {
  const w = world();
  assert.ok(handoffTargetsOf(w.facilityConfig)('CTR', 'ARRIVAL').some(t => t.facilityId === 'TESTFIELD' && t.positionId === 'TF_LC'));
  const lc = w.efsp.snapshotFor().facilityTopology.find(f => f.facilityId === 'TESTFIELD').positions.find(p => p.positionId === 'TF_LC');
  assert.deepEqual(lc.receives, ['ARRIVAL'], 'an ARRIVAL only: no OVERFLIGHT, no DEPARTURE');
});

test('CTR → TF_LC: PROPOSE mints the tower\'s replica at HANDED_TO_TOWER; ACCEPT files it in the arrivals Bay; CHECKED_IN moves control; CTR drops; LC walks it to DROPPED', async () => {
  const w = world();
  const ex = proposed(w, 'TWR1');
  assert.equal(ex.T().coordination.state, 'INITIATED');
  const r0 = ex.R();
  assert.equal(r0.ownerPositionId, 'TF_LC');
  assert.equal(r0.stripType, 'ARRIVAL');
  assert.equal(r0.state, 'HANDED_TO_TOWER', 'the tower\'s own state (ARRIVAL_STATE_OWNERS), not CTR\'s INBOUND');
  assert.equal(r0.bayId, 'tf-lc-coordination');
  assert.equal(r0.coordination.mintedForCoordination, true);

  const accepted = mustLc(w, ex, ACCEPT);
  assert.equal(accepted.coordination.state, 'ACTIVE');
  assert.equal(accepted.bayId, 'tf-lc-arrivals');
  assert.equal(ex.T().coordination.state, 'ACTIVE', 'CTR\'s copy mirrors the ACCEPT');
  assert.equal(ex.T().state, 'INBOUND', 'CTR\'s copy keeps its state (ARRIVAL has no senderStateOnAccept)');
  assert.equal(ex.R().coordination.control.holder, 'TRANSFERRING', 'control stays with CTR until check-in (H142)');

  const checkedIn = mustLc(w, ex, CHECK_IN);
  assert.equal(checkedIn.coordination.control.holder, 'RECEIVING', 'a released handoff: control moves at check-in');
  assert.deepEqual(ex.T().coordination.separationResponsibilityRef, { facilityId: 'TESTFIELD', positionId: 'TF_LC' });

  const dropped = mustAct(w.efsp, w.c.CTR, 'CTR', ex.T(), { kind: 'DropStrip' });
  assert.equal(dropped.state, 'DROPPED', 'CTR drops its copy, as after a handoff to AP');
  assert.equal(ex.R().coordination.control.holder, 'RECEIVING', 'the tower keeps the flight and its record, as AP does');

  const press = async (pos, facility = 'TESTFIELD') => {
    await lapseNlaGuard(w.wallClock);
    const strip = w.efsp.boardStoreFor(facility).getStrip(r0.stripId);
    return mustAct(w.efsp, w.c[pos], pos, strip, { kind: 'InvokeNla' });
  };
  assert.equal((await press('TF_LC')).state, 'FINAL');
  assert.equal((await press('TF_LC')).state, 'LANDED');
  const taxiIn = await press('TF_LC');
  assert.equal(taxiIn.state, 'TAXI_IN');
  assert.equal(taxiIn.ownerPositionId, 'TF_GC');
  assert.equal((await press('TF_GC')).state, 'DROPPED');
});

test('not released: control stays with CTR after check-in until the aircraft is inside the tower\'s zone, then the tick moves it', () => {
  const w = world();
  const ex = proposed(w, 'TWR2', { released: false });
  mustLc(w, ex, ACCEPT);
  const bound = w.efsp.correlationStore.apply({ clientMutationId: crypto.randomUUID(), flightDataId: ex.flightDataId, baseRev: 0, op: { kind: 'BindTrack', trackId: '201' } }, 'CTR', 'c-CTR');
  assert.equal(bound.ok, true, JSON.stringify(bound));
  w.place('201', OUTSIDE);
  mustLc(w, ex, CHECK_IN);
  assert.equal(w.efsp.settleHandoffControl().moved, 0, 'outside the zone: nothing moves');
  assert.equal(ex.R().coordination.control.holder, 'TRANSFERRING');
  w.place('201', IN_CZ);
  assert.equal(w.efsp.settleHandoffControl().moved, 1);
  assert.equal(ex.R().coordination.control.holder, 'RECEIVING');
  assert.equal(ex.T().coordination.control.trigger, 'IN_AIRSPACE');
  assert.equal(ex.T().coordination.control.airspaceId, 'TF-CZ');
});

test('not released: the tower may ask for the release, CTR grants it, control moves at check-in', () => {
  const w = world();
  const ex = proposed(w, 'TWR3', { released: false });
  mustLc(w, ex, ACCEPT);
  mustLc(w, ex, { kind: 'ControlRelease', action: 'REQUEST' });
  mustAct(w.efsp, w.c.CTR, 'CTR', ex.T(), { kind: 'ControlRelease', action: 'GRANT' });
  mustLc(w, ex, CHECK_IN);
  assert.equal(ex.R().coordination.control.holder, 'RECEIVING');
});

test('the tower REJECTs: both Strips say REJECTED, CTR keeps the flight; CTR cancels the refused proposal and the replica goes', () => {
  const w = world();
  const ex = proposed(w, 'TWR4');
  const rejected = mustLc(w, ex, { kind: 'HANDOFF', action: 'REJECT' });
  assert.equal(rejected.coordination.state, 'REJECTED');
  assert.equal(ex.T().coordination.state, 'REJECTED');
  assert.deepEqual(ex.T().coordination.separationResponsibilityRef, { facilityId: 'CENTER', positionId: 'CTR' });
  mustAct(w.efsp, w.c.CTR, 'CTR', ex.T(), { kind: 'HANDOFF', action: 'CANCEL' });
  assert.equal(ex.T().coordination, null);
  assert.equal(ex.R().state, 'DROPPED', 'the refused replica is retired');
});

test('CTR cancels before the tower answers: the replica is retired, CTR\'s Strip is as before', () => {
  const w = world();
  const ex = proposed(w, 'TWR5');
  mustAct(w.efsp, w.c.CTR, 'CTR', ex.T(), { kind: 'HANDOFF', action: 'CANCEL' });
  assert.equal(ex.T().coordination, null);
  assert.equal(ex.T().state, 'INBOUND');
  assert.equal(ex.R().state, 'DROPPED');
});

test('TF_LC unstaffed and nobody offered its hat: the PROPOSE is NO_RECEIVING_POSITION, no replica', () => {
  const w = world({ staffed: { CTR: 'CENTER' } });
  const enroute = mustAct(w.efsp, w.c.CTR, 'CTR', null, { kind: 'CreateStrip', bayId: 'ctr-enroute', rackId: 'main', stripType: 'ARRIVAL', flightData: ARRIVAL_FLIGHT_DATA });
  const ack = act(w.efsp, w.c.CTR, 'CTR', enroute, proposeTo());
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'NO_RECEIVING_POSITION');
  assert.equal(w.efsp.boardStoreFor('TESTFIELD').getAll().length, 0);
});

test('the tower receives only: it proposes no HANDOFF and answers no POINT_OUT', () => {
  const w = world();
  const ex = proposed(w, 'TWR6');
  mustLc(w, ex, ACCEPT);
  const back = asLc(w, ex, { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'CENTER', toPositionId: 'CTR' });
  assert.equal(back.ok, false);
  assert.equal(back.reason, 'PERMISSION_DENIED', 'LC proposes nothing (only its DEPARTED press hands off, nla-handoff.js)');

  const po = act(w.efsp, w.c.CTR, 'CTR', mustAct(w.efsp, w.c.CTR, 'CTR', null, {
    kind: 'CreateStrip', bayId: 'ctr-enroute', rackId: 'main', stripType: 'ARRIVAL', flightData: { ...ARRIVAL_FLIGHT_DATA, callsign: 'TWR7' },
  }), { kind: 'POINT_OUT', action: 'PROPOSE', toFacilityId: 'TESTFIELD', toPositionId: 'TF_LC' });
  assert.equal(po.ok, false);
  assert.match(po.detail, /TF_LC does not take a POINT_OUT/);
});

test('the tower cannot CANCEL the HANDOFF its own DEPARTED press proposed (unchanged: CANCEL is not a receiver\'s action)', async () => {
  const w = world({ field: towerField({ departureHandoff: { TF_LC: 'CTR' } }) });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TWR8');
  await lapseNlaGuard(w.wallClock);
  const handed = mustAct(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  assert.equal(handed.state, 'HANDED_OFF');
  assert.equal(handed.coordination.state, 'INITIATED');
  const cancel = act(w.efsp, w.c.TF_LC, 'TF_LC', handed, { kind: 'HANDOFF', action: 'CANCEL' });
  assert.equal(cancel.ok, false);
  assert.equal(cancel.reason, 'PERMISSION_DENIED');
});

test('ADR 0162: one controller Primary at CTR and TF_LC: the tower\'s replica is accepted in the same Mutation, CHECKED_IN still owed', () => {
  const w = world({ staffed: { CTR: 'CENTER' } });
  w.efsp.handleMessage(w.c.CTR.session, { type: 'efsp-set-positions', facilityId: 'TESTFIELD', signedOn: ['TF_LC'] });
  const ex = proposed(w, 'TWR9');
  assert.equal(ex.T().coordination.state, 'ACTIVE');
  assert.equal(ex.R().bayId, 'tf-lc-arrivals');
  assert.equal(ex.R().coordination.control.holder, 'TRANSFERRING', 'control waits for the check-in (ADR 0122)');
});
