// A departure handed straight to another Facility by its DEPARTED NLA (DES-ROLES §4.6, §7; ROLES-PLAN-S4 Task S4).
// The NLA keeps naming the receiving role (AP) for the in-Facility transfer; only a Facility with no AP and a
// `departureHandoff` for the owner turns the press into a cross-Facility HANDOFF: HANDED_OFF and the PROPOSE in one
// Mutation, as the owner. One target is direct, several are the controller's pick (`transferChoices`, `toPositionId`).
// Through handleMessage, against the shipped facility files plus fixture Facilities in a facility directory per world.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { testfield, generatedFacilities, departureBays, centerFacility, writeFacility } from './helpers/fixture-facilities.mjs';
import { crew, act, mustAct, steppedWallClock, lapseNlaGuard, DEPARTURE_FLIGHT_DATA } from './helpers/efsp-scenario.mjs';
import { giveFrequencies } from './helpers/frequency-answer.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const TF = ['TF_OPS', 'TF_CD', 'TF_GC', 'TF_LC'];
const tf = (overrides) => testfield({ bays: departureBays('TF'), ...overrides });

/** A fresh EFSP over the shipped files plus `fixtures`, everyone in `staffed` (Position -> Facility) signed on. */
function world(fixtures, staffed) {
  const paths = withPaths('efsp-departure-handoff-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  for (const f of fixtures) writeFacility(paths.file('facilities'), f);
  const wallClock = steppedWallClock();
  const efsp = createEfsp({ env: paths.env, facilityConfig: createFacilityConfig({ env: paths.env }), wallClock });
  giveFrequencies(efsp);
  return { efsp, c: crew(efsp, staffed), wallClock };
}
const staffedAt = (facilityId, ids) => Object.fromEntries(ids.map(id => [id, facilityId]));

/** OPS creates a departure; every press is an NLA press by the Strip's owner, until it is DEPARTED at `<prefix>_LC`. */
async function walkToDeparted(w, facilityId, prefix, callsign) {
  const id = (role) => (prefix ? `${prefix}_${role}` : role);
  let s = mustAct(w.efsp, w.c[id('OPS')], id('OPS'), null, {
    kind: 'CreateStrip', bayId: prefix ? `${prefix.toLowerCase()}-ops-proposed` : 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { ...DEPARTURE_FLIGHT_DATA, callsign },
  });
  const owners = [s.ownerPositionId];
  for (let i = 0; i < 12 && s.state !== 'DEPARTED'; i++) {
    await lapseNlaGuard(w.wallClock);
    const ack = act(w.efsp, w.c[s.ownerPositionId], s.ownerPositionId, s, { kind: 'InvokeNla' });
    assert.equal(ack.ok, true, `InvokeNla from ${s.state}: ${JSON.stringify(ack)}`);
    w.lastAck = ack; // the DEPARTED press's, once the walk ends
    s = ack.strip;
    if (owners[owners.length - 1] !== s.ownerPositionId) owners.push(s.ownerPositionId);
  }
  assert.equal(s.state, 'DEPARTED', `${callsign} reached DEPARTED`);
  assert.deepEqual(owners, ['OPS', 'CD', 'GC', 'LC'].map(id), `${callsign}: OPS → CD → GC → LC`);
  assert.equal(s.facilityId || facilityId, facilityId);
  return s;
}

const stripAt = (w, facilityId, stripId) => w.efsp.boardStoreFor(facilityId).getStrip(stripId);

/** LC's DEPARTED press hands to `ctrFacility`/`ctr`: a proposed replica there, ACCEPT, CHECKED_IN, then LC drops its copy. */
async function handOffAndDrop(w, facilityId, lc, strip, { ctrFacility = 'CENTER', ctr = 'CTR', toPositionId } = {}) {
  await lapseNlaGuard(w.wallClock);
  const ack = act(w.efsp, w.c[lc], lc, strip, { kind: 'InvokeNla', ...(toPositionId ? { toPositionId } : {}) });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(ack.undoable, undefined, 'a cross-Facility HANDOFF is not undone (CANCEL is its way back)');
  const handed = ack.strip;
  assert.equal(handed.state, 'HANDED_OFF');
  assert.equal(handed.ownerPositionId, lc, 'the tower keeps its copy');
  assert.equal(handed.coordination.primitive, 'HANDOFF');
  assert.equal(handed.coordination.state, 'INITIATED');
  assert.equal(handed.coordination.peerFacilityId, ctrFacility);
  assert.equal(handed.coordination.peerPositionId, ctr);
  const replica = stripAt(w, ctrFacility, handed.coordination.peerStripId);
  assert.ok(replica, `a replica on ${ctrFacility}'s Board`);
  assert.equal(replica.ownerPositionId, ctr);
  assert.equal(replica.state, 'HANDED_OFF');
  assert.equal(replica.coordination.state, 'INITIATED');
  assert.equal(replica.flightDataId, strip.flightDataId, 'one flight data');

  const accepted = mustAct(w.efsp, w.c[ctr], ctr, replica, { kind: 'HANDOFF', action: 'ACCEPT' });
  assert.equal(accepted.coordination.state, 'ACTIVE');
  const checkedIn = mustAct(w.efsp, w.c[ctr], ctr, accepted, { kind: 'HANDOFF', action: 'CHECKED_IN' });
  assert.equal(checkedIn.coordination.control.holder, 'RECEIVING', `control at ${ctr}`);
  assert.equal(stripAt(w, facilityId, strip.stripId).coordination.state, 'ACTIVE', 'the tower\'s copy mirrors the ACCEPT');

  await lapseNlaGuard(w.wallClock);
  const dropped = mustAct(w.efsp, w.c[lc], lc, stripAt(w, facilityId, strip.stripId), { kind: 'InvokeNla' });
  assert.equal(dropped.state, 'DROPPED', 'the tower drops its copy (§4.6)');
  assert.notEqual(stripAt(w, ctrFacility, replica.stripId).state, 'DROPPED', `${ctr}'s Strip lives on`);
}

test('TESTFIELD → CENTER: OPS, CD, GC, LC by NLA; LC\'s DEPARTED press proposes the HANDOFF to CTR; ACCEPT; LC drops its copy', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF1');
  assert.deepEqual(w.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s), { toState: 'HANDED_OFF', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] }, 'one target: no pick, named for the label');
  await handOffAndDrop(w, 'TESTFIELD', 'TF_LC', s);
});

test('CTR unstaffed and nobody offered its hat: the status is inhibited, the press is NLA_INHIBITED and the Strip stays DEPARTED, untouched', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], staffedAt('TESTFIELD', TF));
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF2');
  assert.deepEqual(w.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s), { inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] },
    'follows presence, as in the Facility; still names where it would go, for the label');
  await lapseNlaGuard(w.wallClock);
  const ack = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  assert.equal(ack.ok, false, JSON.stringify(ack));
  assert.equal(ack.reason, 'NLA_INHIBITED');
  const now = stripAt(w, 'TESTFIELD', s.stripId);
  assert.equal(now.state, 'DEPARTED');
  assert.equal(now.rev, s.rev, 'not bumped');
  assert.equal(now.bayId, s.bayId);
  assert.equal(now.coordination || null, null, 'no coordination link');
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 0, 'no replica at CENTER');
});

test('F-408 across Facilities: CTR signing on re-sends TESTFIELD\'s DEPARTED Strip with its handoff in the same response; signing off inhibits it again', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], staffedAt('TESTFIELD', TF));
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF10');
  const ctr = { controllerId: 'c-CTR', who: 'CTR' };
  const sentIn = (res) => res.broadcasts.filter(b => b && b.type === 'efsp-board-delta' && b.facilityId === 'TESTFIELD')
    .flatMap(b => b.strips.updated).find(x => x.stripId === s.stripId);
  const on = w.efsp.handleMessage(ctr, { type: 'efsp-set-positions', facilityId: 'CENTER', signedOn: ['CTR'] });
  assert.deepEqual(on.ack.signedOn, ['CTR']);
  assert.deepEqual(sentIn(on) && sentIn(on).nla, { toState: 'HANDED_OFF', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] }, 'the sign-on\'s own response carries the new status');
  const off = w.efsp.handleMessage(ctr, { type: 'efsp-set-positions', facilityId: 'CENTER', signedOn: [] });
  assert.deepEqual(sentIn(off) && sentIn(off).nla, { inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] }, 'and the sign-off\'s');
  const again = w.efsp.handleMessage(ctr, { type: 'efsp-set-positions', facilityId: 'CENTER', signedOn: [] });
  assert.equal(sentIn(again), undefined, 'nothing moved: not sent again');
});

test('two Centers, only CTR2 staffed: one target, no transferChoices; the press hands to CTR2', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: ['CTR', 'CTR2'] } }), centerFacility('CENTER2', 'CTR2', 6)],
    { ...staffedAt('TESTFIELD', TF), CTR2: 'CENTER2' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF9');
  assert.deepEqual(w.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s), { toState: 'HANDED_OFF', handoffTo: [{ facilityId: 'CENTER2', positionId: 'CTR2' }] }, 'CTR is not present: no pick');
  await handOffAndDrop(w, 'TESTFIELD', 'TF_LC', s, { ctrFacility: 'CENTER2', ctr: 'CTR2' });
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 0, 'nothing at CENTER');
});

test('two Centers (departureHandoff [CTR, CTR2]): the pick; no toPositionId is RECEIVER_REQUIRED; CTR2 lands on CENTER2', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: ['CTR', 'CTR2'] } }), centerFacility('CENTER2', 'CTR2', 6)],
    { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER', CTR2: 'CENTER2' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF3');
  assert.deepEqual(w.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s), {
    toState: 'HANDED_OFF', transferChoices: ['CTR', 'CTR2'],
    handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }, { facilityId: 'CENTER2', positionId: 'CTR2' }],
  });
  await lapseNlaGuard(w.wallClock);
  const none = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  assert.equal(none.reason, 'RECEIVER_REQUIRED', JSON.stringify(none));
  assert.match(none.detail, /CTR, CTR2/);
  const outside = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla', toPositionId: 'AP' });
  assert.equal(outside.reason, 'NOT_A_RECEIVER', JSON.stringify(outside));
  assert.equal(stripAt(w, 'TESTFIELD', s.stripId).rev, s.rev, 'a refused pick changes nothing');
  await handOffAndDrop(w, 'TESTFIELD', 'TF_LC', s, { ctrFacility: 'CENTER2', ctr: 'CTR2', toPositionId: 'CTR2' });
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 0, 'nothing at CENTER');
});

test('no AP and no departureHandoff: DEPARTED stays inhibited', async () => {
  const w = world([tf()], staffedAt('TESTFIELD', TF));
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF4');
  await lapseNlaGuard(w.wallClock);
  const ack = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  assert.equal(ack.reason, 'NLA_INHIBITED');
  assert.equal(ack.detail, 'no receiving Position present');
});

test('shipped INCIRLIK: LC\'s DEPARTED press still transfers to AP in the Facility (it has an AP)', async () => {
  const ids = ['OPS', 'CD', 'GC', 'LC', 'AP'];
  const w = world([], { ...staffedAt('INCIRLIK', ids), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'INCIRLIK', null, 'INC1');
  assert.deepEqual(w.efsp.boardStoreFor('INCIRLIK').nlaStatusFor(s), { toState: 'HANDED_OFF', transferTo: 'AP' });
  await lapseNlaGuard(w.wallClock);
  const ack = act(w.efsp, w.c.LC, 'LC', s, { kind: 'InvokeNla' });
  assert.ok(ack.undoable, 'the in-Facility transfer is undoable, as before');
  const handed = ack.strip;
  assert.equal(handed.ownerPositionId, 'AP');
  assert.equal(handed.state, 'HANDED_OFF');
  assert.equal(handed.coordination || null, null, 'no cross-Facility HANDOFF');
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 0);
});

test('§7: the same walk on each of 10 generated Facilities, every one handing its departures to CTR', async () => {
  const fields = generatedFacilities(10).map((f, k) => ({ ...f, bays: departureBays(`G${k + 1}`), departureHandoff: { [`G${k + 1}_LC`]: 'CTR' } }));
  const staffed = { CTR: 'CENTER' };
  for (const f of fields) Object.assign(staffed, staffedAt(f.facility, f.positions));
  const w = world(fields, staffed);
  for (const [k, f] of fields.entries()) {
    const prefix = `G${k + 1}`;
    const s = await walkToDeparted(w, f.facility, prefix, `GEN${k + 1}`);
    await handOffAndDrop(w, f.facility, `${prefix}_LC`, s);
  }
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 10, 'ten replicas at CENTER');
});

// ── fix round 1: the drag, the undo, the control invariant and a throw ──

test('a drag into a Bay implying HANDED_OFF at TF_LC is refused: the cross-Facility step is the NLA or Coordinate', async () => {
  const bays = departureBays('TF');
  bays.TF_LC = [...bays.TF_LC, { bayId: 'tf-lc-handed-off', rackIds: ['main'], impliesState: 'HANDED_OFF' }];
  const w = world([tf({ bays, departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF5');
  const ack = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'MoveStrip', bayId: 'tf-lc-handed-off', rackId: 'main' });
  assert.equal(ack.ok, false, JSON.stringify(ack));
  assert.equal(ack.reason, 'VALIDATION_ERROR');
  assert.match(ack.detail, /use the NLA or Coordinate/);
  assert.equal(stripAt(w, 'TESTFIELD', s.stripId).state, 'DEPARTED');
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 0, 'no replica at CENTER');
});

test('the open undo of the DEPARTED press is blocked once the handoff is proposed (no restore under the link)', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF6');
  const departedPress = w.lastAck.undoable;
  assert.ok(departedPress && departedPress.actionId, 'the LUAW → DEPARTED press is undoable before the handoff');
  await lapseNlaGuard(w.wallClock);
  mustAct(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  const undo = act(w.efsp, w.c.TF_LC, 'TF_LC', null, { kind: 'Undo', actionId: departedPress.actionId });
  assert.equal(undo.ok, false, JSON.stringify(undo));
  const now = stripAt(w, 'TESTFIELD', s.stripId);
  assert.equal(now.state, 'HANDED_OFF');
  assert.equal(now.coordination.state, 'INITIATED', 'the link stands');
});

test('the walk and handoff with CRCSYNC_CONTROL_INVARIANT=throw: no control repair is ever needed', async () => {
  const saved = process.env.CRCSYNC_CONTROL_INVARIANT;
  process.env.CRCSYNC_CONTROL_INVARIANT = 'throw';
  try {
    const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
    const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF7');
    await handOffAndDrop(w, 'TESTFIELD', 'TF_LC', s);
  } finally {
    if (saved === undefined) delete process.env.CRCSYNC_CONTROL_INVARIANT; else process.env.CRCSYNC_CONTROL_INVARIANT = saved;
  }
});

test('a throw inside the PROPOSE leaves the Strip DEPARTED, and its NLA is still the handoff (never the Drop)', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF8');
  const center = w.efsp.boardStoreFor('CENTER');
  const real = center.receiveCoordinationProposal;
  center.receiveCoordinationProposal = () => { throw new Error('test: the peer Board throws'); };
  await lapseNlaGuard(w.wallClock);
  const ack = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  center.receiveCoordinationProposal = real;
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'INTERNAL_ERROR');
  const now = stripAt(w, 'TESTFIELD', s.stripId);
  assert.equal(now.state, 'DEPARTED');
  assert.equal(now.coordination || null, null);
  assert.deepEqual(w.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(now), { toState: 'HANDED_OFF', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] });
  await lapseNlaGuard(w.wallClock);
  await handOffAndDrop(w, 'TESTFIELD', 'TF_LC', now);
});

// ── final review: the press meets the PROPOSE's own offer checks in its status (track degradation, ADR 0122 guards) ──

test('a degraded track: the DEPARTED status is inhibited with the PROPOSE\'s own refusal; the press is refused alike, nothing changes', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF11');
  w.efsp.flightDataStore.setField(s.flightDataId, 'identity.trackDegradationFlag', 'CST', { by: 'TF_LC' });
  const detail = 'track degradation (CST) forces verbal coordination — a note is required';
  assert.deepEqual(w.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s), { inhibited: detail, reason: 'VALIDATION_ERROR', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] },
    'N1: the disabled press still names CTR, never "to AP"');
  await lapseNlaGuard(w.wallClock);
  const ack = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla' });
  assert.equal(ack.ok, false, JSON.stringify(ack));
  assert.equal(ack.reason, 'VALIDATION_ERROR');
  assert.equal(ack.detail, detail, 'the status and the press say the same');
  const now = stripAt(w, 'TESTFIELD', s.stripId);
  assert.equal(now.state, 'DEPARTED');
  assert.equal(now.coordination || null, null);
  assert.equal(w.efsp.boardStoreFor('CENTER').getAll().length, 0, 'no replica at CENTER');
});

test('an ADR 0122 offer guard refusing the receiver inhibits the status with its reason; with two targets only both refused inhibit', async () => {
  const { HANDOFF_GUARDS } = require('../src/efsp/handoff-guards.js');
  const guard = ({ phase, receivingPositionId }) => (phase === 'OFFER' && receivingPositionId === 'CTR' ? { reason: 'NOT_IN_TOPOLOGY', detail: 'test: CTR refuses' } : null);
  HANDOFF_GUARDS.push(guard);
  try {
    const one = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
    const s = await walkToDeparted(one, 'TESTFIELD', 'TF', 'TF12');
    assert.deepEqual(one.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s), { inhibited: 'test: CTR refuses', reason: 'NOT_IN_TOPOLOGY', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] });
    const two = world([tf({ departureHandoff: { TF_LC: ['CTR', 'CTR2'] } }), centerFacility('CENTER2', 'CTR2', 6)],
      { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER', CTR2: 'CENTER2' });
    const s2 = await walkToDeparted(two, 'TESTFIELD', 'TF', 'TF13');
    assert.deepEqual(two.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s2).transferChoices, ['CTR', 'CTR2'], 'CTR2 takes it: the pick stands');
  } finally {
    HANDOFF_GUARDS.splice(HANDOFF_GUARDS.indexOf(guard), 1);
  }
});

// N3: the status runs the offer checks on the Strip as the PROPOSE sees it, at the NLA's target state (HANDED_OFF).
test('the status\'s offer check sees the Strip at HANDED_OFF, as the PROPOSE does: a guard reading DEPARTED inhibits neither', async () => {
  const { HANDOFF_GUARDS } = require('../src/efsp/handoff-guards.js');
  const seen = [];
  const guard = ({ phase, strip }) => {
    if (phase !== 'OFFER') return null;
    seen.push(strip.state);
    return strip.state === 'DEPARTED' ? { reason: 'VALIDATION_ERROR', detail: 'test: saw DEPARTED' } : null;
  };
  HANDOFF_GUARDS.push(guard);
  try {
    const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
    const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF15');
    seen.length = 0;
    assert.deepEqual(w.efsp.boardStoreFor('TESTFIELD').nlaStatusFor(s), { toState: 'HANDED_OFF', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] });
    assert.deepEqual(seen, ['HANDED_OFF'], 'the status passed the Strip at its target state');
    assert.equal(s.state, 'DEPARTED', 'and left the Strip itself alone');
    seen.length = 0;
    await handOffAndDrop(w, 'TESTFIELD', 'TF_LC', s);
    assert.ok(seen.length >= 1 && seen.every(x => x === 'HANDED_OFF'), `the PROPOSE saw ${seen.join(',')}`);
  } finally {
    HANDOFF_GUARDS.splice(HANDOFF_GUARDS.indexOf(guard), 1);
  }
});

test('a staffing change that changes only the targets re-sends the Strip: CTR2 signing on turns "to CTR" into the pick', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: ['CTR', 'CTR2'] } }), centerFacility('CENTER2', 'CTR2', 6)],
    { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF14');
  const sentIn = (res) => res.broadcasts.filter(b => b && b.type === 'efsp-board-delta' && b.facilityId === 'TESTFIELD')
    .flatMap(b => b.strips.updated).find(x => x.stripId === s.stripId);
  const on = w.efsp.handleMessage({ controllerId: 'c-CTR2', who: 'CTR2' }, { type: 'efsp-set-positions', facilityId: 'CENTER2', signedOn: ['CTR2'] });
  assert.deepEqual(on.ack.signedOn, ['CTR2']);
  assert.deepEqual(sentIn(on) && sentIn(on).nla && sentIn(on).nla.transferChoices, ['CTR', 'CTR2'], 'the label\'s targets moved: sent again');
});

// ── final review: a pick that is not the one target is refused, never swapped for it ──

test('one cross-Facility target: a toPositionId that is not it is NOT_A_RECEIVER and changes nothing; naming it hands off', async () => {
  const w = world([tf({ departureHandoff: { TF_LC: 'CTR' } })], { ...staffedAt('TESTFIELD', TF), CTR: 'CENTER' });
  const s = await walkToDeparted(w, 'TESTFIELD', 'TF', 'TF15');
  await lapseNlaGuard(w.wallClock);
  const other = act(w.efsp, w.c.TF_LC, 'TF_LC', s, { kind: 'InvokeNla', toPositionId: 'CTR2' });
  assert.equal(other.reason, 'NOT_A_RECEIVER', JSON.stringify(other));
  assert.equal(other.detail, 'CTR2 is not one of CTR');
  assert.equal(stripAt(w, 'TESTFIELD', s.stripId).rev, s.rev, 'not bumped');
  await handOffAndDrop(w, 'TESTFIELD', 'TF_LC', s, { toPositionId: 'CTR' });
});

test('an in-Facility transfer with one receiver: a toPositionId that is not it is NOT_A_RECEIVER; naming it transfers', async () => {
  const ids = ['OPS', 'CD', 'GC', 'LC', 'AP'];
  const w = world([], staffedAt('INCIRLIK', ids));
  const s = await walkToDeparted(w, 'INCIRLIK', null, 'INC2');
  await lapseNlaGuard(w.wallClock);
  const other = act(w.efsp, w.c.LC, 'LC', s, { kind: 'InvokeNla', toPositionId: 'GC' });
  assert.equal(other.reason, 'NOT_A_RECEIVER', JSON.stringify(other));
  assert.equal(other.detail, 'GC is not one of AP');
  assert.equal(stripAt(w, 'INCIRLIK', s.stripId).ownerPositionId, 'LC', 'not transferred');
  const named = act(w.efsp, w.c.LC, 'LC', s, { kind: 'InvokeNla', toPositionId: 'AP' });
  assert.equal(named.ok, true, JSON.stringify(named));
  assert.equal(named.strip.ownerPositionId, 'AP');
});
