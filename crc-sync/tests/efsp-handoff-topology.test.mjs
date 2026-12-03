// DES-ROLES §4.2a (ROLES-PLAN-S4 Task S2): a HANDOFF goes where the topology says (departureHandoff, arrivalFrom), else
// NOT_IN_TOPOLOGY, unaudited. POINT_OUT and the other primitives are not checked. Through handleMessage, against the
// shipped facility files plus three fixture airfields in the facility directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { groundFacility, writeFacility } from './helpers/fixture-facilities.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-handoff-topology-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
  CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
})) process.env[k] = path.join(tmpDir, v);
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

/** A fixture airfield with an AP (`<prefix>_AP`) that has an inbound and a coordination Bay. */
function airfieldWithAp(prefix, facilityId, displayOrder, arrivalFrom) {
  const f = groundFacility(prefix, facilityId, displayOrder);
  const ap = `${prefix}_AP`;
  const lower = ap.toLowerCase();
  return {
    ...f,
    positions: [...f.positions, ap],
    positionClasses: { ...f.positionClasses, [ap]: 'MILITARY_ATC' },
    positionRoles: { ...f.positionRoles, [ap]: 'AP' },
    positionLetters: { ...f.positionLetters, [ap]: 'A' },
    positionRadars: { ...f.positionRadars, [ap]: [] },
    bays: { ...f.bays, [ap]: [{ bayId: `${lower}-inbound`, rackIds: ['main'], impliesState: 'INBOUND' }, { bayId: `${lower}-coordination`, rackIds: ['main'], view: 'coordination' }] },
    ...(arrivalFrom ? { arrivalFrom } : {}),
  };
}
const FACILITY_DIR = process.env.CRCSYNC_EFSP_FACILITY_DIR;
writeFacility(FACILITY_DIR, airfieldWithAp('XA', 'XFIELDA', 6, { XA_AP: ['CTR'] }));
writeFacility(FACILITY_DIR, airfieldWithAp('XB', 'XFIELDB', 7, { XB_AP: ['CTR'] }));
writeFacility(FACILITY_DIR, airfieldWithAp('XC', 'XFIELDC', 8, null));

const { createEfsp } = await import('../src/efsp/index.js');
const { freshEfsp, mustAct, act, hold, airborneDeparture, jumpTo } = await import('./helpers/efsp-scenario.mjs');

const STAFFED = {
  OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK', CTR: 'CENTER', CV_MARSHAL: 'CARRIER',
  XA_AP: 'XFIELDA', XB_AP: 'XFIELDB', XC_AP: 'XFIELDC',
};
const world = () => freshEfsp(createEfsp, STAFFED);
const ARRIVAL_FLIGHT_DATA = { callsign: 'W5', aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAC' };

const handoff = (toFacilityId, toPositionId) => ({ kind: 'HANDOFF', action: 'PROPOSE', toFacilityId, toPositionId });
const mutationLog = () => (fs.existsSync(process.env.CRCSYNC_EFSP_MUTATION_LOG_PATH) ? fs.readFileSync(process.env.CRCSYNC_EFSP_MUTATION_LOG_PATH, 'utf8') : '');

function ctrArrival(efsp, c) {
  return mustAct(efsp, c.CTR, 'CTR', null, { kind: 'CreateStrip', bayId: 'ctr-enroute', rackId: 'main', stripType: 'ARRIVAL', flightData: ARRIVAL_FLIGHT_DATA });
}
function apArrival(efsp, c) {
  return mustAct(efsp, c.AP, 'AP', null, { kind: 'CreateStrip', bayId: 'ap-inbound', rackId: 'main', stripType: 'ARRIVAL', flightData: ARRIVAL_FLIGHT_DATA });
}

function assertNotInTopology(efsp, ack, strip, detail) {
  assert.equal(ack.ok, false, JSON.stringify(ack));
  assert.equal(ack.reason, 'NOT_IN_TOPOLOGY');
  assert.equal(ack.detail, detail);
  const now = efsp.boardStoreFor(strip.facilityId).getStrip(strip.stripId);
  assert.equal(now.rev, strip.rev, 'the Strip is unchanged');
  assert.equal(now.coordination || null, strip.coordination || null, 'no coordination link opened');
}

test('AP\'s DEPARTURE in HANDED_OFF → HANDOFF to CENTER/CTR: ok (today\'s flow)', () => {
  const { efsp, c } = world();
  const strip = airborneDeparture(efsp, c);
  const ack = act(efsp, c.AP, 'AP', strip, handoff('CENTER', 'CTR'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
});

test('AP\'s DEPARTURE → HANDOFF to CARRIER/CV_MARSHAL: NOT_IN_TOPOLOGY, "a DEPARTURE" (the article follows the strip type)', () => {
  const { efsp, c } = world();
  const strip = airborneDeparture(efsp, c);
  const ack = act(efsp, c.AP, 'AP', strip, handoff('CARRIER', 'CV_MARSHAL'));
  assertNotInTopology(efsp, ack, strip, 'CV_MARSHAL is not where AP hands a DEPARTURE');
});

// FAA 7110.65 ¶5-4-5: a handoff goes to the controller whose airspace the aircraft enters next, either way; CENTER's
// arrivalFrom names AP (a divert, or a return to hold at a Center fix).
test('AP\'s ARRIVAL in INBOUND → HANDOFF to CENTER/CTR: ok (CENTER\'s arrivalFrom names AP, ¶5-4-5)', () => {
  const { efsp, c } = world();
  const strip = apArrival(efsp, c);
  const ack = act(efsp, c.AP, 'AP', strip, handoff('CENTER', 'CTR'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(efsp.boardStoreFor('CENTER').getAll().length, 1, 'a replica at CENTER');
});

test('the same with the controller also Primary at CTR (ADR 0162 self-coordination): ok, the replica at CENTER', () => {
  const { efsp, c } = world();
  hold(efsp, c.CTR.session, 'CENTER', []);
  hold(efsp, c.AP.session, 'INCIRLIK', ['AP']);
  hold(efsp, c.AP.session, 'CENTER', ['CTR']);
  const strip = apArrival(efsp, c);
  const ack = act(efsp, c.AP, 'AP', strip, handoff('CENTER', 'CTR'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(efsp.boardStoreFor('CENTER').getAll().length, 1, 'a replica at CENTER');
});

test('AP\'s ARRIVAL → HANDOFF to a Position no arrivalFrom names it for (XFIELDA/XA_AP): NOT_IN_TOPOLOGY, unaudited', () => {
  const { efsp, c } = world();
  const strip = apArrival(efsp, c);
  const before = mutationLog();
  const ack = act(efsp, c.AP, 'AP', strip, handoff('XFIELDA', 'XA_AP'));
  assertNotInTopology(efsp, ack, strip, 'XA_AP is not where AP hands an ARRIVAL');
  assert.equal(efsp.boardStoreFor('XFIELDA').getAll().length, 0, 'no replica at XFIELDA');
  assert.doesNotMatch(mutationLog().slice(before.length), /NOT_IN_TOPOLOGY/, 'the Board logs none of its refusals');
});

test('holding both ends does not widen the topology (ADR 0162): AP\'s ARRIVAL to XFIELDA/XA_AP, also held, NOT_IN_TOPOLOGY', () => {
  const { efsp, c } = world();
  hold(efsp, c.XA_AP.session, 'XFIELDA', []);
  hold(efsp, c.AP.session, 'INCIRLIK', ['AP']);
  hold(efsp, c.AP.session, 'XFIELDA', ['XA_AP']);
  const strip = apArrival(efsp, c);
  const ack = act(efsp, c.AP, 'AP', strip, handoff('XFIELDA', 'XA_AP'));
  assertNotInTopology(efsp, ack, strip, 'XA_AP is not where AP hands an ARRIVAL');
  assert.equal(efsp.boardStoreFor('XFIELDA').getAll().length, 0, 'no replica at XFIELDA');
});

test('AP\'s ARRIVAL → POINT_OUT to CTR: ok (only a HANDOFF follows the topology)', () => {
  const { efsp, c } = world();
  const strip = apArrival(efsp, c);
  const ack = act(efsp, c.AP, 'AP', strip, { kind: 'POINT_OUT', action: 'PROPOSE', toFacilityId: 'CENTER', toPositionId: 'CTR' });
  assert.equal(ack.ok, true, JSON.stringify(ack));
});

test('CTR\'s ARRIVAL → HANDOFF to CARRIER/CV_MARSHAL and to INCIRLIK/AP: both ok', () => {
  const { efsp, c } = world();
  const toMarshal = act(efsp, c.CTR, 'CTR', ctrArrival(efsp, c), handoff('CARRIER', 'CV_MARSHAL'));
  assert.equal(toMarshal.ok, true, JSON.stringify(toMarshal));
  const toAp = act(efsp, c.CTR, 'CTR', ctrArrival(efsp, c), handoff('INCIRLIK', 'AP'));
  assert.equal(toAp.ok, true, JSON.stringify(toAp));
});

test('two fixture airfields with arrivalFrom CTR: CTR hands to either; a third with none refuses', () => {
  const { efsp, c } = world();
  for (const [facilityId, positionId] of [['XFIELDA', 'XA_AP'], ['XFIELDB', 'XB_AP']]) {
    const ack = act(efsp, c.CTR, 'CTR', ctrArrival(efsp, c), handoff(facilityId, positionId));
    assert.equal(ack.ok, true, `${positionId}: ${JSON.stringify(ack)}`);
  }
  const strip = ctrArrival(efsp, c);
  const ack = act(efsp, c.CTR, 'CTR', strip, handoff('XFIELDC', 'XC_AP'));
  assertNotInTopology(efsp, ack, strip, 'XC_AP is not where CTR hands an ARRIVAL');
});

test('a target named under the wrong Facility is not in the topology either', () => {
  const { efsp, c } = world();
  const strip = ctrArrival(efsp, c);
  const ack = act(efsp, c.CTR, 'CTR', strip, handoff('XFIELDA', 'AP'));
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'NOT_IN_TOPOLOGY');
});

test('every strip-type family names its handoffDirection: DEPARTURE, ARRIVAL, BOTH, the rest null', async () => {
  const authority = (await import('../src/efsp/authority/index.js')).default;
  const expected = { DEPARTURE: 'DEPARTURE', ARRIVAL: 'ARRIVAL', OVERFLIGHT: 'BOTH' };
  for (const stripType of authority.stripTypeNames()) {
    assert.ok(Object.prototype.hasOwnProperty.call(authority.stripTypeFamily(stripType), 'handoffDirection'), `${stripType} declares the key`);
    assert.equal(authority.handoffDirectionOf(stripType), expected[stripType] || null, stripType);
  }
  assert.equal(authority.handoffDirectionOf('NOPE'), null);
});

// OVERFLIGHT follows both directions ('BOTH'): departureHandoff then arrivalFrom.
function overflightInSector(efsp, crewMember, positionId, bayId) {
  const strip = mustAct(efsp, crewMember, positionId, null, { kind: 'CreateStrip', bayId, rackId: 'main', stripType: 'OVERFLIGHT', flightData: ARRIVAL_FLIGHT_DATA });
  return jumpTo(efsp, crewMember, positionId, strip, 'IN_SECTOR');
}

test('OVERFLIGHT IN_SECTOR: CTR → INCIRLIK/AP ok (arrivalFrom), AP → CENTER/CTR ok (departureHandoff)', () => {
  const { efsp, c } = world();
  const ctrHeld = overflightInSector(efsp, c.CTR, 'CTR', 'ctr-enroute');
  assert.equal(ctrHeld.state, 'IN_SECTOR');
  const toAp = act(efsp, c.CTR, 'CTR', ctrHeld, handoff('INCIRLIK', 'AP'));
  assert.equal(toAp.ok, true, JSON.stringify(toAp));
  const apHeld = overflightInSector(efsp, c.AP, 'AP', 'ap-overflight');
  const toCtr = act(efsp, c.AP, 'AP', apHeld, handoff('CENTER', 'CTR'));
  assert.equal(toCtr.ok, true, JSON.stringify(toCtr));
});

test('OVERFLIGHT IN_SECTOR from a Position with no topology entry (XC_AP) → CENTER/CTR: NOT_IN_TOPOLOGY', () => {
  const { efsp, c } = world();
  const strip = overflightInSector(efsp, c.XC_AP, 'XC_AP', 'xc_ap-inbound');
  const ack = act(efsp, c.XC_AP, 'XC_AP', strip, handoff('CENTER', 'CTR'));
  assertNotInTopology(efsp, ack, strip, 'CTR is not where XC_AP hands an OVERFLIGHT');
});

// ROLES-PLAN-S4 Task S7: a topology target must be able to hold the Strip's type. 'BOTH' (OVERFLIGHT) takes the
// arrivalFrom targets too, and CARRIER's arrivalFrom names CV_MARSHAL for CTR and AP, but the Marshal has no Bay for an
// OVERFLIGHT and its replicaOnReceipt maps only ARRIVAL at INBOUND (ADR 0101 DR-3).
test('S7: CTR\'s OVERFLIGHT IN_SECTOR → HANDOFF to CARRIER/CV_MARSHAL: NOT_IN_TOPOLOGY (the Marshal cannot hold one)', () => {
  const { efsp, c } = world();
  const strip = overflightInSector(efsp, c.CTR, 'CTR', 'ctr-enroute');
  const ack = act(efsp, c.CTR, 'CTR', strip, handoff('CARRIER', 'CV_MARSHAL'));
  assertNotInTopology(efsp, ack, strip, 'CV_MARSHAL is not where CTR hands an OVERFLIGHT');
  assert.equal(efsp.boardStoreFor('CARRIER').getAll().length, 0, 'no replica at CARRIER');
});

test('S7: CTR\'s ARRIVAL at INBOUND → HANDOFF to CARRIER/CV_MARSHAL: still ok (minted as the recovery at STACK)', () => {
  const { efsp, c } = world();
  const ack = act(efsp, c.CTR, 'CTR', ctrArrival(efsp, c), handoff('CARRIER', 'CV_MARSHAL'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
});

test('S7: AP\'s OVERFLIGHT IN_SECTOR → HANDOFF to CENTER/CTR: still ok (CTR has an OVERFLIGHT Bay)', () => {
  const { efsp, c } = world();
  const strip = overflightInSector(efsp, c.AP, 'AP', 'ap-overflight');
  const ack = act(efsp, c.AP, 'AP', strip, handoff('CENTER', 'CTR'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
});

test('S7: the resolver\'s targets for CTR\'s OVERFLIGHT leave out CV_MARSHAL; its ARRIVAL keeps it', () => {
  const { efsp } = world();
  const rules = efsp.boardStoreFor('CENTER')._rules;
  const ids = (stripType) => rules.handoffTargets('CTR', stripType).map(t => `${t.facilityId}/${t.positionId}`);
  assert.ok(!ids('OVERFLIGHT').includes('CARRIER/CV_MARSHAL'), ids('OVERFLIGHT').join(', '));
  assert.ok(ids('OVERFLIGHT').includes('INCIRLIK/AP'), ids('OVERFLIGHT').join(', '));
  assert.ok(ids('ARRIVAL').includes('CARRIER/CV_MARSHAL'), ids('ARRIVAL').join(', '));
  assert.ok(ids('ARRIVAL').includes('INCIRLIK/AP'), ids('ARRIVAL').join(', '));
});
