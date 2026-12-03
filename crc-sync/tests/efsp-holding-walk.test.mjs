// The ADR 0132 holding walk (docs/adr/0132 "The holding walk", DES-ROLES §7; ROLES-PLAN-S7 Task P3): one controller
// holds two Positions, and each row says what must still hold. One test per row, through handleMessage, against the
// shipped files plus TESTFIELD (no AP, departures to CTR) and KONYA (Incirlik's layout at LTAN, its AP's hat CTR's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { testfield, departureBays, airfieldFacility, writeFacility, walkToDeparted } from './helpers/fixture-facilities.mjs';
import { act, mustAct, steppedWallClock, lapseNlaGuard, hold, DEPARTURE_FLIGHT_DATA } from './helpers/efsp-scenario.mjs';
import { giveFrequencies } from './helpers/frequency-answer.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { ParMonitor } = require('../src/surveillance/par-monitor.js');

const KONYA = { ...airfieldFacility('KONYA', 'KONYA', 100, 'LTAN'), consolidation: {
  ...airfieldFacility('KONYA', 'KONYA', 100, 'LTAN').consolidation, KONYA_AP: ['CTR'],
} };
const TF = testfield({ bays: departureBays('TF'), departureHandoff: { TF_LC: 'CTR' } });
const GROUND = ['OPS', 'CD', 'GC'];

/** A fresh EFSP over the shipped files plus TESTFIELD and KONYA; nobody signed on. */
function world() {
  const paths = withPaths('efsp-holding-walk-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  writeFacility(paths.file('facilities'), TF);
  writeFacility(paths.file('facilities'), KONYA);
  const wallClock = steppedWallClock();
  const efsp = createEfsp({ env: paths.env, facilityConfig: createFacilityConfig({ env: paths.env }), wallClock });
  giveFrequencies(efsp);
  return { efsp, wallClock, c: {} };
}

/** Controller `id` holds `positions` ({ positionId: facilityId }); `w.c[positionId]` acts for it. */
function holder(w, id, positions) {
  const session = { controllerId: id, who: id };
  const byFacility = {};
  for (const [p, f] of Object.entries(positions)) (byFacility[f] = byFacility[f] || []).push(p);
  for (const [f, ids] of Object.entries(byFacility)) {
    const res = hold(w.efsp, session, f, ids);
    assert.deepEqual(res.ack.signedOn, ids, `${id} at ${f}: ${JSON.stringify(res.ack)}`);
  }
  for (const [p, f] of Object.entries(positions)) w.c[p] = { session, facilityId: f };
  return session;
}
const at = (f, prefix, roles) => Object.fromEntries(roles.map(r => [prefix ? `${prefix}_${r}` : r, f]));
const seqs = (w) => Object.fromEntries(w.efsp.snapshotFor().facilities.map(f => [f, w.efsp.boardStoreFor(f).currentSeq]));
const stripAt = (w, f, id) => w.efsp.boardStoreFor(f).getStrip(id);
const raw = (w, session, msg) => w.efsp.handleMessage(session, { version: 1, clientMutationId: `hw-${Math.random()}`, ...msg });

/** A MISSION line at TAC_C2, ON_STATION. */
function missionLine(w, callsign) {
  let l = mustAct(w.efsp, w.c.TAC_C2, 'TAC_C2', null, { kind: 'CreateStrip', bayId: 'tac-c2-tasked', rackId: 'main', stripType: 'MISSION', flightData: { callsign } });
  for (const toState of ['AIRBORNE', 'ON_STATION']) l = mustAct(w.efsp, w.c.TAC_C2, 'TAC_C2', l, { kind: 'SetState', toState });
  return l;
}

test('LC + CTR, TESTFIELD: TF_LC hands its departure to CTR; one controller at both: the PROPOSE is accepted at once (ADR 0162); the MRU refusal is the acting Position\'s', async () => {
  const w = world();
  holder(w, 'ground', at('TESTFIELD', 'TF', GROUND));
  const x = holder(w, 'x', { TF_LC: 'TESTFIELD', CTR: 'CENTER', TAC_C2: 'TACTICAL' });
  // the same controller acting as TAC_C2 (MRU, ADR 0025): no coordination primitive at all
  const line = missionLine(w, 'MRU1');
  const mru = act(w.efsp, w.c.TAC_C2, 'TAC_C2', line, { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'CENTER', toPositionId: 'CTR' });
  assert.deepEqual([mru.ok, mru.reason], [false, 'PERMISSION_DENIED'], JSON.stringify(mru));
  // acting as TF_LC: the departure walks and the DEPARTED press proposes the HANDOFF to CTR
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TFW1');
  await lapseNlaGuard(w.wallClock);
  const press = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  assert.equal(press.ok, true, JSON.stringify(press));
  assert.equal(press.strip.state, 'HANDED_OFF');
  assert.equal(press.strip.coordination.peerPositionId, 'CTR');
  // Today's answer, pinned (ADR 0162, later than ADR 0132's row): the sender holds the receiver, so the PROPOSE is
  // accepted in the same Mutation; the state changes are real (HANDED_OFF, ACTIVE), CTR's ACCEPT press is not owed.
  const replica = stripAt(w, 'CENTER', press.strip.coordination.peerStripId);
  assert.equal(replica.coordination.state, 'ACTIVE', 'accepted at once: one controller holds both ends (ADR 0162)');
  assert.equal(stripAt(w, 'TESTFIELD', s.stripId).coordination.state, 'ACTIVE', 'the tower\'s copy mirrors it');
  const again = act(w.efsp, w.c.CTR, 'CTR', replica, { kind: 'HANDOFF', action: 'ACCEPT' });
  assert.equal(again.ok, false, 'nothing left to accept');
  const checkedIn = mustAct(w.efsp, w.c.CTR, 'CTR', stripAt(w, 'CENTER', replica.stripId), { kind: 'HANDOFF', action: 'CHECKED_IN' });
  assert.equal(checkedIn.coordination.control.holder, 'RECEIVING', 'CHECKED_IN stays the controller\'s press (ADR 0122)');
  assert.equal(w.c.CTR.session, x);
});

test('LC + CTR, Incirlik with AP unstaffed: LC\'s DEPARTED press is inhibited, AP has no consolidation, so no hat goes to CTR', async () => {
  const w = world();
  holder(w, 'ground', at('INCIRLIK', null, GROUND));
  holder(w, 'x', { LC: 'INCIRLIK', CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'INCIRLIK', null, 'INCW1');
  assert.deepEqual(w.efsp.boardStoreFor('INCIRLIK').nlaStatusFor(s), { inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', transferTargets: ['AP'] });
  assert.equal(w.efsp.positionStoreFor('INCIRLIK').consolidatedAt('AP'), null, 'nobody covers AP');
  await lapseNlaGuard(w.wallClock);
  const press = act(w.efsp, w.c.LC, 'LC', s, { kind: 'InvokeNla' });
  assert.deepEqual([press.ok, press.reason], [false, 'NLA_INHIBITED']);
  const ctr = w.efsp.snapshotFor().positions.find(p => p.facilityId === 'CENTER' && p.positionId === 'CTR');
  assert.deepEqual(ctr.hatOffers, [], 'CTR is offered no Incirlik hat');
});

test('LC + AP, one Facility: with LC left, its hat is AP\'s, inside Incirlik', () => {
  const w = world();
  const x = holder(w, 'x', { LC: 'INCIRLIK', AP: 'INCIRLIK' });
  hold(w.efsp, x, 'INCIRLIK', ['AP']);
  assert.equal(w.efsp.positionStoreFor('INCIRLIK').consolidatedAt('LC'), 'AP');
});

test('KONYA_LC + LC: two towers; a Konya Strip is never acted on as Incirlik\'s LC; each field\'s runway and PAR are its own', async () => {
  const w = world();
  holder(w, 'konya-ground', at('KONYA', 'KONYA', GROUND));
  const x = holder(w, 'x', { KONYA_LC: 'KONYA', LC: 'INCIRLIK' });
  const s = await walkToDeparted(w, 'KONYA', 'KONYA', 'KON1');
  const before = seqs(w);
  const unchanged = () => {
    assert.deepEqual(seqs(w), before, 'neither Board moved');
    assert.equal(stripAt(w, 'KONYA', s.stripId).rev, s.rev);
  };
  // acting LC, naming KONYA: the message's Facility is not LC's
  const named = raw(w, x, { type: 'efsp-mutation', facilityId: 'KONYA', actingPositionId: 'LC', stripId: s.stripId, baseRev: s.rev, op: { kind: 'InvokeNla' } }).ack;
  assert.deepEqual([named.ok, named.reason], [false, 'FACILITY_MISMATCH'], JSON.stringify(named));
  unchanged();
  // acting LC, naming none: Incirlik's Board, where the Konya Strip is not
  const unnamed = raw(w, x, { type: 'efsp-mutation', actingPositionId: 'LC', stripId: s.stripId, baseRev: s.rev, op: { kind: 'InvokeNla' } }).ack;
  assert.deepEqual([unnamed.ok, unnamed.reason, unnamed.facilityId], [false, 'NOT_FOUND', 'INCIRLIK'], JSON.stringify(unnamed));
  unchanged();
  // acting KONYA_LC from a session that holds only Incirlik's LC
  const other = { controllerId: 'y', who: 'y' };
  hold(w.efsp, other, 'INCIRLIK', ['GC']);
  const notHeld = raw(w, other, { type: 'efsp-mutation', actingPositionId: 'KONYA_LC', stripId: s.stripId, baseRev: s.rev, op: { kind: 'InvokeNla' } }).ack;
  assert.deepEqual([notHeld.ok, notHeld.reason], [false, 'NOT_HOLDING_POSITION'], JSON.stringify(notHeld));
  unchanged();

  // runway status: each field's record carries its own Facility, and an op at one leaves the other
  const incirlikBefore = JSON.stringify(w.efsp.runwayStatusStore.getRunwayStatus('INCIRLIK'));
  const closed = raw(w, x, { type: 'efsp-runway-status-mutation', actingPositionId: 'KONYA_LC', op: { kind: 'CloseRunway', runwayId: '05/23', reason: 'FOD' } }).ack;
  assert.equal(closed.ok, true, JSON.stringify(closed));
  assert.equal(closed.facilityId, 'KONYA');
  assert.equal(closed.runwayStatus.facilityId, 'KONYA');
  assert.equal(w.efsp.runwayStatusStore.getRunwayStatus('KONYA').runways[0].status, 'CLOSED');
  assert.equal(JSON.stringify(w.efsp.runwayStatusStore.getRunwayStatus('INCIRLIK')), incirlikBefore, 'Incirlik\'s runway untouched');
  assert.equal(w.efsp.runwayStatusStore.getRunwayStatus('INCIRLIK').facilityId, 'INCIRLIK');

  // PAR: each field's final is its own Facility's, at its own ICAO
  for (const f of ['INCIRLIK', 'KONYA']) w.efsp.runwayStatusStore.setActiveRunwayFromWind(f, { windFromTrue: 50, windKt: 10 });
  const monitor = new ParMonitor({
    facilityConfig: w.efsp.facilityConfig, boardStoreFor: w.efsp.boardStoreFor, flightDataOf: () => null, correlatedTrackId: () => null,
    runwayViewOf: (f) => w.efsp.runwayStatusStore.statusView(f), trackOf: () => null,
    tuning: { defaultGlideslopeDeg: 3.06, sampleMs: 500, trailPlots: 12, coverage: { rangeNm: 20, azimuthHalfDeg: 15, elevationMinDeg: -1, elevationMaxDeg: 7, apexBeyondNm: 0.5 } },
  });
  const finals = monitor.finalApproaches().map(a => [a.facilityId, a.positionId]);
  assert.deepEqual(finals.filter(([f]) => f === 'INCIRLIK' || f === 'KONYA').sort(), [['INCIRLIK', 'PAR'], ['KONYA', 'KONYA_PAR']]);
});

test('KONYA_LC + CTR: a Konya departure goes to KONYA_AP\'s hat, CTR\'s, under KONYA; then CTR by departureHandoff; the Strips stay on KONYA\'s Board', async () => {
  const w = world();
  holder(w, 'konya-ground', at('KONYA', 'KONYA', GROUND));
  const x = holder(w, 'x', { KONYA_LC: 'KONYA', CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'KONYA', 'KONYA', 'KON2');
  // KONYA_AP unstaffed: CTR is offered its hat, named with its Facility
  assert.equal(w.efsp.positionStoreFor('KONYA').consolidatedAt('KONYA_AP'), 'CTR');
  assert.deepEqual(w.efsp.boardStoreFor('KONYA').nlaStatusFor(s), { toState: 'HANDED_OFF', transferTo: 'KONYA_AP' }, 'KONYA_AP is present through CTR\'s hat');
  await lapseNlaGuard(w.wallClock);
  const handed = mustAct(w.efsp, w.c.KONYA_LC, 'KONYA_LC', s, { kind: 'InvokeNla' });
  assert.equal(handed.ownerPositionId, 'KONYA_AP');
  assert.equal(stripAt(w, 'KONYA', s.stripId).ownerPositionId, 'KONYA_AP', 'on KONYA\'s Board');
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 0, 'nothing on CENTER\'s');
  const ctr = w.efsp.snapshotFor().positions.find(p => p.facilityId === 'CENTER' && p.positionId === 'CTR');
  assert.deepEqual(ctr.hatOffers.map(o => [o.positionId, o.facilityId]), [['KONYA_AP', 'KONYA']], 'the offer names KONYA');
  // CTR's controller takes the hat: a sign-on at KONYA_AP under KONYA; the Strip stays KONYA_AP's
  const taken = hold(w.efsp, x, 'KONYA', ['KONYA_LC', 'KONYA_AP']);
  assert.deepEqual(taken.ack.signedOn, ['KONYA_LC', 'KONYA_AP']);
  w.c.KONYA_AP = { session: x, facilityId: 'KONYA' };
  assert.equal(stripAt(w, 'KONYA', s.stripId).ownerPositionId, 'KONYA_AP');
  // KONYA_AP hands to CTR, the topology's departureHandoff
  const now = stripAt(w, 'KONYA', s.stripId);
  const proposed = mustAct(w.efsp, w.c.KONYA_AP, 'KONYA_AP', now, { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'CENTER', toPositionId: 'CTR' });
  assert.equal(proposed.coordination.peerFacilityId, 'CENTER');
  assert.equal(stripAt(w, 'KONYA', s.stripId).facilityId || 'KONYA', 'KONYA', 'Konya\'s copy stays on KONYA\'s Board');
});

test('KONYA_LC + Incirlik AP: a Konya departure is never offered to Incirlik\'s AP; a HANDOFF there is NOT_IN_TOPOLOGY', async () => {
  const w = world();
  holder(w, 'konya-ground', at('KONYA', 'KONYA', GROUND));
  holder(w, 'x', { KONYA_LC: 'KONYA', AP: 'INCIRLIK' });
  const s = await walkToDeparted(w, 'KONYA', 'KONYA', 'KON3');
  const status = w.efsp.boardStoreFor('KONYA').nlaStatusFor(s);
  assert.deepEqual(status, { inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', transferTargets: ['KONYA_AP'] }, 'KONYA_AP is not present, and AP is no stand-in');
  // with KONYA_AP held too, the departure goes there, and from there not to Incirlik's AP
  holder(w, 'x', { KONYA_LC: 'KONYA', KONYA_AP: 'KONYA' });
  await lapseNlaGuard(w.wallClock);
  const handed = mustAct(w.efsp, w.c.KONYA_LC, 'KONYA_LC', s, { kind: 'InvokeNla' });
  assert.equal(handed.ownerPositionId, 'KONYA_AP');
  const before = seqs(w);
  const ack = act(w.efsp, w.c.KONYA_AP, 'KONYA_AP', handed, { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'INCIRLIK', toPositionId: 'AP' });
  assert.deepEqual([ack.ok, ack.reason], [false, 'NOT_IN_TOPOLOGY'], JSON.stringify(ack));
  assert.equal(ack.detail, 'AP is not where KONYA_AP hands a DEPARTURE');
  assert.deepEqual(seqs(w), before, 'no Board moved');
  assert.deepEqual(w.efsp.facilityConfig.topology.handoffTargetsFor('KONYA_AP', 'DEPARTURE'), [{ facilityId: 'CENTER', positionId: 'CTR' }]);
});

test('TAC_C2 + LC: the coordination refusal is TAC_C2\'s when it acts, never LC\'s', async () => {
  const w = world();
  holder(w, 'ground', at('INCIRLIK', null, GROUND));
  holder(w, 'x', { TAC_C2: 'TACTICAL', LC: 'INCIRLIK', AP: 'INCIRLIK', CTR: 'CENTER' });
  const line = missionLine(w, 'MRU2');
  const mru = act(w.efsp, w.c.TAC_C2, 'TAC_C2', line, { kind: 'POINT_OUT', action: 'PROPOSE', toFacilityId: 'CENTER', toPositionId: 'CTR' });
  assert.deepEqual([mru.ok, mru.reason], [false, 'PERMISSION_DENIED'], JSON.stringify(mru));
  // LC acting, the same controller: its departure walks to AP by NLA; no MRU refusal on the way
  const s = await walkToDeparted(w, 'INCIRLIK', null, 'INCW2');
  await lapseNlaGuard(w.wallClock);
  const handed = act(w.efsp, w.c.LC, 'LC', s, { kind: 'InvokeNla' });
  assert.equal(handed.ok, true, JSON.stringify(handed));
  assert.equal(handed.strip.ownerPositionId, 'AP');
  const ap = act(w.efsp, w.c.AP, 'AP', handed.strip, { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'CENTER', toPositionId: 'CTR' });
  assert.equal(ap.ok, true, JSON.stringify(ap));
});

test('CV_APP1 + CV_APP2: one role twice in one Facility; the Strip\'s owner decides which Position acts', async () => {
  const w = world();
  holder(w, 'deck', { CV_MARSHAL: 'CARRIER', CV_PRIFLY: 'CARRIER' });
  holder(w, 'x', { CV_APP1: 'CARRIER', CV_APP2: 'CARRIER' });
  if (w.efsp.carrierStore.caseValue('CVN-72') !== 'III') {
    const caseIii = raw(w, w.c.CV_PRIFLY.session, { type: 'efsp-carrier-mutation', actingPositionId: 'CV_PRIFLY', op: { kind: 'SetCarrierState', field: 'case', value: 'III' } }).ack;
    assert.equal(caseIii.ok, true, JSON.stringify(caseIii));
  }
  let s = mustAct(w.efsp, w.c.CV_MARSHAL, 'CV_MARSHAL', null, {
    kind: 'CreateStrip', bayId: 'cv-marshal-stack', rackId: 'main', stripType: 'CV_RECOVERY', flightData: { sideNumber: '301', aircraftType: 'FA18C' },
  });
  // Case III: STACK -> COMMENCED (Marshal) -> FINAL_APPROACH at a lane the stack feeds
  for (let i = 0; i < 4 && !/^CV_APP/.test(s.ownerPositionId); i++) {
    await lapseNlaGuard(w.wallClock);
    s = mustAct(w.efsp, w.c[s.ownerPositionId], s.ownerPositionId, s, { kind: 'InvokeNla' });
  }
  const owner = s.ownerPositionId;
  assert.ok(['CV_APP1', 'CV_APP2'].includes(owner), `at a lane: ${owner}`);
  const other = owner === 'CV_APP1' ? 'CV_APP2' : 'CV_APP1';
  assert.equal(w.c[owner].session, w.c[other].session, 'one controller holds both lanes');
  const before = seqs(w);
  await lapseNlaGuard(w.wallClock);
  const asOther = act(w.efsp, w.c[other], other, s, { kind: 'InvokeNla' });
  assert.deepEqual([asOther.ok, asOther.reason], [false, 'NOT_OWNER'], JSON.stringify(asOther));
  assert.deepEqual(seqs(w), before, 'the other lane changes nothing');
  const asOwner = act(w.efsp, w.c[owner], owner, s, { kind: 'InvokeNla' });
  assert.equal(asOwner.ok, true, JSON.stringify(asOwner));
});

test('fixtures: KONYA is Incirlik\'s layout at LTAN under its own ids, and TESTFIELD has no AP', () => {
  assert.deepEqual(KONYA.frequencyOwners, ['LTAN']);
  assert.equal(KONYA.runwayStatus.airportIcao, 'LTAN');
  assert.deepEqual(KONYA.positionServices.KONYA_LC, ['LTAN/TWR']);
  assert.deepEqual(KONYA.departureHandoff, { KONYA_AP: 'CTR' });
  assert.deepEqual(KONYA.consolidation.KONYA_AP, ['CTR']);
  assert.ok(!TF.positions.some(p => /_AP$/.test(p)));
  assert.equal(DEPARTURE_FLIGHT_DATA.departureAirport, 'LTAG', 'the walk files LTAG; the Strip\'s Board is the acting Position\'s');
});
