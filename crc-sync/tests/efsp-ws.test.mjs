import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { slot } from './helpers/wire-slots.mjs';

// facility-config.js reads its path at module load — override before import.
const paths = withPaths('efsp-ws-test-', { CRCSYNC_EFSP_FACILITY_DIR: 'facilities' }).apply();
const tmpDir = paths.dir;

const { handleMessage, directedFor, RESYNC_RING_WINDOW } = await import('../src/efsp/efsp-ws.js');
const { BoardStore } = await import('../src/efsp/board-store.js');
import { fullRules } from "./helpers/full-rules.mjs";
import { withPaths } from './helpers/with-paths.mjs';
const { FlightDataStore } = await import('../src/efsp/flight-data-store.js');
const { CorrelationStore } = await import('../src/efsp/correlation-store.js');
const { PositionStore } = await import('../src/efsp/position-store.js');
const facilityConfig = (await import('../src/efsp/facility-config.js')).createFacilityConfig();
const blockMap = await import('../src/efsp/block-map.js');
const nla = await import('../src/efsp/nla.js');
const permission = await import('../src/efsp/permission.js');
const classPermission = (await import('./helpers/permission.mjs')).classPermission();
const coordination = await import('../src/efsp/coordination.js');

// Mirrors index.js's real multi-Facility `rules`/ctx wiring exactly (not a
// hand-simplified subset) — otherwise this fixture would silently diverge
// from what the running server actually does. WP4A (docs/adr/0013): one
// {BoardStore, PositionStore} pair per Facility, one shared FlightDataStore,
// `ctx.boardStoreFor('INCIRLIK')`/`ctx.positionStoreFor('INCIRLIK')` kept as direct INCIRLIK aliases so
// every pre-WP4A test below (which references them directly) is unchanged.
function makeCtx() {
  const flightDataStore = new FlightDataStore();
  const facilityIds = facilityConfig.getFacilityIds();
  const facilities = new Map();

  for (const facilityId of facilityIds) {
    const positionStore = new PositionStore(facilityConfig.getPositionSet(facilityId), facilityConfig.getHatMaps(facilityId));
    const rules = {
      resolveBlockTarget: (blockId, stripType) => blockMap.resolveBlockTarget(stripType, blockId),
      bayImpliesState: (bayId) => facilityConfig.bayImpliesState(bayId, facilityId),
      bayForImpliedState: (positionId, state) => facilityConfig.bayForImpliedState(positionId, state, facilityId),
      coordinationBayFor: (positionId) => facilityConfig.coordinationBayFor(positionId, facilityId),
      computeNla: (strip, flightData, now, ctx) => nla.computeNla(strip, flightData, now, ctx),
      isValidState: (state, stripType) => nla.isValidState(state, stripType),
      isValidStripType: (stripType) => blockMap.isValidStripType(stripType),
      isStaffed: (id) => positionStore.isStaffed(id),
      consolidatedAt: (id) => positionStore.consolidatedAt(id),
      canMutate: (actingPositionId, opKind) => classPermission.canMutate(actingPositionId, opKind),
      canCreateStripType: (actingPositionId, stripType) => classPermission.canCreateStripType(actingPositionId, stripType),
      canActOnState: (actingPositionId, stripType, state) => classPermission.canActOnState(actingPositionId, stripType, state),
      isSelfCoordinated: (controllerId, id) => positionStore.isSelfCoordinated(controllerId, id),
      baysFor: (positionId) => facilityConfig.getBaysFor(positionId, facilityId),
      facilityId,
      peerBoard: (otherFacilityId) => {
        const other = facilities.get(otherFacilityId);
        return other ? other.boardStore : null;
      },
      coordinationEffect: (primitive) => coordination.coordinationEffect(primitive),
    };
    const boardStore = new BoardStore(flightDataStore, fullRules(rules));
    facilities.set(facilityId, { boardStore, positionStore });
  }

  // WP5 (docs/adr/0045) — the fourth store, wired exactly as index.js does it,
  // so the correlation dispatch path below is exercised against the real ctx
  // shape rather than a hand-simplified one.
  const correlationStore = new CorrelationStore({ flightDataExists: (id) => !!flightDataStore.getFlightData(id) });
  return {
    flightDataStore, facilityConfig, correlationStore, permission: classPermission,
    boardStoreFor: (facilityId) => (facilities.get(facilityId) || {}).boardStore || null,
    positionStoreFor: (facilityId) => (facilities.get(facilityId) || {}).positionStore || null,
  };
}

function noopPersist() {}

function createStripMsg(overrides = {}) {
  return {
    version: 1, type: 'efsp-mutation',
    clientMutationId: crypto.randomUUID(),
    actingPositionId: 'OPS',
    op: {
      kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main',
      flightData: { callsign: 'VIPER1', aircraftType: 'F16', wakeCategory: 'M', departureAirport: 'LTAG', destinationAirport: 'LTAC', route: 'DCT', requestedAltitude: '250' },
    },
    ...overrides,
  };
}

const SESSION = { controllerId: 'controller-1', who: 'Alice' };

// A real client sends efsp-set-positions before it ever mutates, and
// efsp-ws.js now requires the acting Position to be one the sending session
// is Primary at. Fixtures declare the same thing, the same way.
function holding(ctx, session, signedOn) {
  handleMessage(ctx, session, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn }, noopPersist);
}

// Only OPS may CreateStrip (guide §4.1 rule 3, enforced by permission.js) —
// tests that need a Strip owned by GC/LC/etc. must create it as OPS and
// then TransferStrip it, exactly like a real controller would.
function createStripOwnedBy(ctx, toPositionId, bayId) {
  const opsSession = { controllerId: 'controller-ops', who: 'Ops1' };
  holding(ctx, opsSession, ['OPS']);
  const created = handleMessage(ctx, opsSession, createStripMsg(), noopPersist);
  if (!created.ack.ok) throw new Error('fixture setup failed: ' + JSON.stringify(created.ack));
  const strip = created.ack.strip;

  const transferMsg = {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'OPS', stripId: strip.stripId, baseRev: strip.rev,
    op: { kind: 'TransferStrip', toPositionId, bayId, rackId: 'main' },
  };
  const transferred = handleMessage(ctx, opsSession, transferMsg, noopPersist);
  if (!transferred.ack.ok) throw new Error('fixture setup (transfer) failed: ' + JSON.stringify(transferred.ack));
  return transferred.ack.strip;
}

test('an unrecognized message type returns null (not an EFSP message)', () => {
  const ctx = makeCtx();
  const result = handleMessage(ctx, SESSION, { type: 'not-efsp' }, noopPersist);
  assert.equal(result, null);
});

test('a successful efsp-mutation returns both an ack and a broadcast, and calls persist', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  let persisted = false;
  const result = handleMessage(ctx, SESSION, createStripMsg(), () => { persisted = true; });

  assert.equal(result.ack.type, 'efsp-mutation-ack');
  assert.equal(result.ack.ok, true);
  assert.ok(result.ack.strip);
  assert.ok(slot(result, 'primary'));
  assert.equal(slot(result, 'primary').type, 'efsp-board-delta');
  assert.equal(slot(result, 'primary').strips.updated.length, 1);
  assert.equal(persisted, true);
});

test('a failed efsp-mutation returns only an ack (no broadcast), and does not persist', () => {
  const ctx = makeCtx();
  let persisted = false;
  const badMsg = createStripMsg({ op: { ...createStripMsg().op, flightData: { ...createStripMsg().op.flightData, callsign: 'WAYTOOLONGACALLSIGN' } } });
  const result = handleMessage(ctx, SESSION, badMsg, () => { persisted = true; });

  assert.equal(result.ack.ok, false);
  assert.equal(slot(result, 'primary'), undefined);
  assert.equal(persisted, false);
});

test('a rejected mutation\'s ack includes the human-readable detail, not just the bare reason code', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const created = handleMessage(ctx, SESSION, createStripMsg(), noopPersist); // PROPOSED
  const strip = created.ack.strip;
  // PROPOSED's own NLA is now transfer-shaped (transfers to CD) — occupy CD
  // so the doctrine-bypass check below is actually reached, rather than
  // this Mutation instead being rejected earlier for "no receiving Position
  // present", which isn't what this test is about.
  ctx.positionStoreFor('INCIRLIK').setSignedOnPositions('controller-cd', 'CD-Holder', ['CD']);

  // Drop straight into a Bay whose implied state (RUNWAY_QUEUE) skips
  // ahead of PROPOSED's legal next state (PENDING_CLEARANCE) — the exact
  // doctrine-bypass case board/placement.js's `validateBayImpliedTransition`
  // exists to reject, with a detail string explaining why.
  const moveMsg = {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'OPS', stripId: strip.stripId, baseRev: strip.rev,
    op: { kind: 'MoveStrip', bayId: 'lc-runway-queue', rackId: 'rwy-05' },
  };
  const result = handleMessage(ctx, SESSION, moveMsg, noopPersist);
  assert.equal(result.ack.ok, false);
  assert.equal(result.ack.reason, 'VALIDATION_ERROR');
  assert.match(result.ack.detail, /only valid next state/);
});

test('a DropStrip mutation broadcasts the stripId under "gone", not "updated"', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const created = handleMessage(ctx, SESSION, createStripMsg(), noopPersist);
  const strip = created.ack.strip;

  const dropMsg = {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'OPS', stripId: strip.stripId, baseRev: strip.rev,
    op: { kind: 'DropStrip', reason: 'test' },
  };
  const result = handleMessage(ctx, SESSION, dropMsg, noopPersist);
  assert.equal(result.ack.ok, true);
  assert.deepEqual(slot(result, 'primary').strips.updated, []);
  assert.deepEqual(slot(result, 'primary').strips.gone, [strip.stripId]);
});

// ── efsp-resync: exactly two paths ──────────────────────────────────────

test('resync within the ring-buffer window returns an efsp-board-delta, not a snapshot', () => {
  const ctx = makeCtx();
  const before = ctx.boardStoreFor('INCIRLIK').currentSeq;
  handleMessage(ctx, SESSION, createStripMsg(), noopPersist);

  const result = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: before, boardEpoch: ctx.boardStoreFor('INCIRLIK').epoch }, noopPersist);
  assert.equal(result.ack.answer, 'delta');
});

test('resync with lastBoardSeq far outside the window returns a full efsp-snapshot', () => {
  const ctx = makeCtx();
  handleMessage(ctx, SESSION, createStripMsg(), noopPersist);

  const result = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: -999999 }, noopPersist);
  assert.equal(result.ack.answer, 'snapshot');
  assert.ok(Array.isArray(result.ack.strips));
  assert.ok(Array.isArray(result.ack.flightDataList));
  assert.ok(Array.isArray(result.ack.positions));
  assert.ok(Array.isArray(result.ack.bays));
});

test('resync with a missing/non-finite lastBoardSeq is treated as TOO_OLD (snapshot), the safe default', () => {
  const ctx = makeCtx();
  const result = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK' }, noopPersist);
  assert.equal(result.ack.answer, 'snapshot');
});

test('resync from a client AHEAD of the server returns a snapshot — the server restarted', () => {
  // The case a cleared or rolled-back Board produces, and the one the window
  // check missed for its whole life: `currentSeq - lastSeq` goes NEGATIVE, which
  // is trivially <= the window, so the server replayed a delta from an empty
  // ring, found nothing, and told a client holding a whole Board of Strips that
  // nothing had changed. They never went away.
  const ctx = makeCtx();
  const ahead = ctx.boardStoreFor('INCIRLIK').currentSeq + 50;

  const result = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: ahead }, noopPersist);
  assert.equal(result.ack.answer, 'snapshot', 'a client ahead of the server must be re-seeded, not patched');
  // And the snapshot is authoritative about emptiness: applyEfspSnapshot
  // clears before it fills, so this is what actually removes the stale Strips.
  assert.deepEqual(result.ack.strips, []);
});

test('resync never returns a third message type — only efsp-board-delta or efsp-snapshot', () => {
  const ctx = makeCtx();
  handleMessage(ctx, SESSION, createStripMsg(), noopPersist);
  for (const lastBoardSeq of [ctx.boardStoreFor('INCIRLIK').currentSeq, 0, -1, ctx.boardStoreFor('INCIRLIK').currentSeq - RESYNC_RING_WINDOW, ctx.boardStoreFor('INCIRLIK').currentSeq + 1]) {
    const result = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq }, noopPersist);
    assert.ok(['delta', 'snapshot'].includes(result.ack.answer));
  }
});

// ── efsp-set-positions ───────────────────────────────────────────────────

test('setting signed-on positions acks with the actually-signed-on set and broadcasts positions', () => {
  const ctx = makeCtx();
  const result = handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC', 'LC'] }, noopPersist);
  assert.deepEqual(result.ack.signedOn.sort(), ['GC', 'LC']);
  assert.equal(result.ack.warnings.length, 0);
  assert.equal(slot(result, 'primary').type, 'efsp-board-delta');
  assert.equal(slot(result, 'primary').positions.updated.length, 6); // all of INCIRLIK's Positions reported (PAR since L18, no SFA since ADR 0117, no RSU since ADR 0126)
});

test('GC vacated with Strips while LC is staffed: the Strips stay GC\'s, the warning is offeredTo:LC, LC\'s Positions entry carries the standing hatOffer, and no frame is sent (ADR 0105, 0110)', () => {
  const ctx = makeCtx();
  handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC'] }, noopPersist); // Alice is signed on at GC
  handleMessage(ctx, { controllerId: 'controller-2', who: 'Bob' }, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['LC'] }, noopPersist); // Bob signs on at LC

  // gc-coordination implies no state, which is all this fixture needs ("GC owns a Strip").
  const strip = createStripOwnedBy(ctx, 'GC', 'gc-coordination');

  const result = handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: [] }, noopPersist); // Alice vacates GC
  assert.deepEqual(result.ack.warnings, [{ positionId: 'GC', count: 1, offeredTo: 'LC' }]);
  assert.equal(ctx.boardStoreFor('INCIRLIK').getStrip(strip.stripId).ownerPositionId, 'GC', 'nothing is reassigned to LC');
  const lcEntry = slot(result, 'primary').positions.updated.find(p => p.positionId === 'LC');
  assert.deepEqual(lcEntry.hatOffers, [{ positionId: 'GC', facilityId: 'INCIRLIK', count: 1, onRunway: 0, observersFirst: false }]);
  assert.equal('consolidatedPositions' in lcEntry, false);
  assert.equal(result.directed, undefined, 'the offer is standing state, not a directed frame (docs/adr/0110)');
  const bob = { controllerId: 'controller-2', who: 'Bob' };
  // Accepting is an ordinary sign-on to GC: Bob now holds both, and the ack says so.
  const accepted = handleMessage(ctx, bob, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['LC', 'GC'] }, noopPersist);
  assert.deepEqual(accepted.ack.signedOn.sort(), ['GC', 'LC']);
  assert.deepEqual(accepted.ack.combination.positions, ['LC', 'GC']);
  assert.equal(ctx.boardStoreFor('INCIRLIK').getStrip(strip.stripId).ownerPositionId, 'GC', 'still GC\'s, now advanceable by the one who holds GC');
});

test('vacating a Position with Strips and nobody on its offer list reports offeredTo:null, distinctly, and does not silently drop the Strip', () => {
  const ctx = makeCtx();
  handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC'] }, noopPersist); // GC signed on, but nobody signed on at LC
  // gc-coordination (not gc-taxi-in) — this fixture just needs "GC owns
  // a Strip", and gc-taxi-in now implies TAXI_IN (Phase 2), which a fresh
  // PROPOSED Strip can't legally jump straight to (correctly rejected by
  // `validateBayImpliedTransition`). gc-coordination implies no state.
  const strip = createStripOwnedBy(ctx, 'GC', 'gc-coordination');

  const result = handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: [] }, noopPersist);
  assert.deepEqual(result.ack.warnings, [{ positionId: 'GC', count: 1, offeredTo: null }]);
  // Strip ownership is untouched — still GC, which is now unstaffed; this
  // is the D19 boundary condition itself, surfaced rather than hidden.
  assert.equal(ctx.boardStoreFor('INCIRLIK').getStrip(strip.stripId).ownerPositionId, 'GC');
});

test('vacating a Position that owns no Strips produces no warnings at all', () => {
  const ctx = makeCtx();
  handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC'] }, noopPersist);
  const result = handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: [] }, noopPersist);
  assert.deepEqual(result.ack.warnings, []);
});

test('a non-abrupt vacate does NOT auto-promote a waiting Observer; the Observer takes the Position by declaring it again (F1, docs/adr/0110 §3)', () => {
  const ctx = makeCtx();
  const bob = { controllerId: 'controller-2', who: 'Bob' };
  handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC'] }, noopPersist); // Alice Primary
  handleMessage(ctx, bob, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC'] }, noopPersist); // Bob Observer

  createStripOwnedBy(ctx, 'GC', 'gc-coordination'); // see the comment above the other two uses of this fixture

  const result = handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: [] }, noopPersist); // Alice explicitly vacates
  assert.equal(ctx.positionStoreFor('INCIRLIK').isStaffed('GC'), false); // Bob was NOT auto-promoted
  assert.deepEqual(result.ack.warnings, [{ positionId: 'GC', count: 1, offeredTo: null }]);
  const gcEntry = slot(result, 'primary').positions.updated.find(p => p.positionId === 'GC');
  assert.equal(gcEntry.primary, null);
  assert.deepEqual(gcEntry.observers.map(o => o.controllerId), ['controller-2'], 'the Observer prompt reads primary:null with observers');

  // Bob re-sends the same declared set: the wire path F1 lacked.
  const taken = handleMessage(ctx, bob, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC'] }, noopPersist);
  assert.equal(ctx.positionStoreFor('INCIRLIK').primaryOf('GC'), 'controller-2');
  assert.deepEqual(taken.ack.signedOn, ['GC']);
  const after = slot(taken, 'primary').positions.updated.find(p => p.positionId === 'GC');
  assert.equal(after.primary.controllerId, 'controller-2');
});

// ── WP5 correlation ops — the third dispatch path (docs/adr/0045) ─────────

function bindMsg(overrides = {}) {
  return {
    version: 1, type: 'efsp-correlation-mutation',
    clientMutationId: crypto.randomUUID(),
    actingPositionId: 'OPS',
    op: { kind: 'BindTrack', trackId: '101' },
    ...overrides,
  };
}

/** A DEPARTURE Strip at OPS. A correlation op needs only a flight data record that exists. */
function createOpsStrip(ctx, session) {
  const created = handleMessage(ctx, session, createStripMsg(), noopPersist);
  if (!created.ack.ok) throw new Error('fixture setup failed: ' + JSON.stringify(created.ack));
  return created.ack.strip;
}

test('efsp-correlation-mutation routes, binds, and broadcasts its own delta type', () => {
  const ctx = makeCtx();
  const session = { controllerId: 'c-app', who: 'App1' };
  holding(ctx, session, ['OPS']);
  const strip = createOpsStrip(ctx, session);

  const result = handleMessage(ctx, session, bindMsg({ flightDataId: strip.flightDataId, baseRev: 0 }), noopPersist);

  assert.equal(result.ack.type, 'efsp-correlation-ack');
  assert.equal(result.ack.ok, true, JSON.stringify(result.ack));
  assert.equal(result.ack.correlation.trackId, '101');
  assert.equal(result.ack.correlation.matchedBy, 'BINDING');
  // Its own delta type with its own seq — not a section of efsp-board-delta,
  // because a correlation is not a Strip and rides no Board's sequence.
  assert.equal(slot(result, 'primary').type, 'efsp-correlation-delta');
  assert.equal(slot(result, 'primary').correlations.updated.length, 1);
  assert.ok(Number.isFinite(slot(result, 'primary').correlationSeq));
  assert.equal(slot(result, 'primary').strips, undefined);
});

test('UnbindTrack routes through the same path', () => {
  const ctx = makeCtx();
  const session = { controllerId: 'c-app', who: 'App1' };
  holding(ctx, session, ['OPS']);
  const strip = createOpsStrip(ctx, session);
  handleMessage(ctx, session, bindMsg({ flightDataId: strip.flightDataId, baseRev: 0 }), noopPersist);

  const rev = ctx.correlationStore.getCorrelation(strip.flightDataId).rev;
  const result = handleMessage(ctx, session, bindMsg({
    flightDataId: strip.flightDataId, baseRev: rev, op: { kind: 'UnbindTrack' },
  }), noopPersist);
  assert.equal(result.ack.ok, true, JSON.stringify(result.ack));
  assert.equal(result.ack.correlation.binding, null);
});

test('a correlation op from a session that is not Primary anywhere is refused (docs/adr/0029, third dispatch path)', () => {
  const ctx = makeCtx();
  const owner = { controllerId: 'c-ops3', who: 'Ops3' };
  holding(ctx, owner, ['OPS']);
  const strip = createOpsStrip(ctx, owner);

  // Somebody else acts as AP without being signed on at it.
  const impostor = { controllerId: 'c-nobody', who: 'Nobody' };
  const result = handleMessage(ctx, impostor, bindMsg({ flightDataId: strip.flightDataId, baseRev: 0 }), noopPersist);
  assert.equal(result.ack.ok, false);
  assert.equal(result.ack.reason, 'NOT_HOLDING_POSITION');
  assert.equal(slot(result, 'primary'), undefined);
});

test('any Primary may bind, whichever Facility holds a Strip for that flight', () => {
  // A correlation is not a clearance, and the flight data is shared theater-wide
  // (docs/adr/0013). A controller who can see the contact must be able to say
  // so, even if the Strip is somebody else's.
  const ctx = makeCtx();
  const ops = { controllerId: 'c-ops2', who: 'Ops2' };
  holding(ctx, ops, ['OPS']);
  const strip = createOpsStrip(ctx, ops);

  const ctr = { controllerId: 'c-ctr', who: 'Ctr1' };
  handleMessage(ctx, ctr, { type: 'efsp-set-positions', facilityId: 'CENTER', signedOn: ['CTR'] }, noopPersist);
  const result = handleMessage(ctx, ctr, bindMsg({
    flightDataId: strip.flightDataId, baseRev: 0, actingPositionId: 'CTR',
  }), noopPersist);

  assert.equal(result.ack.ok, true, JSON.stringify(result.ack));
  assert.equal(result.ack.correlation.binding.boundPositionId, 'CTR', 'and the audit says who');
});

test('a refused correlation op still carries the record, so the client renders truth', () => {
  const ctx = makeCtx();
  const session = { controllerId: 'c-app', who: 'App1' };
  holding(ctx, session, ['OPS']);
  const strip = createOpsStrip(ctx, session);
  handleMessage(ctx, session, bindMsg({ flightDataId: strip.flightDataId, baseRev: 0 }), noopPersist);

  const stale = handleMessage(ctx, session, bindMsg({ flightDataId: strip.flightDataId, baseRev: 0, op: { kind: 'BindTrack', trackId: '999' } }), noopPersist);
  assert.equal(stale.ack.ok, false);
  assert.equal(stale.ack.reason, 'STALE_REV');
  assert.equal(stale.ack.correlation.trackId, '101');
});

test('a correlation op for an unknown flight data is refused, not thrown', () => {
  const ctx = makeCtx();
  const session = { controllerId: 'c-ops4', who: 'Ops4' };
  holding(ctx, session, ['OPS']);
  const result = handleMessage(ctx, session, bindMsg({ flightDataId: 'ghost', baseRev: 0 }), noopPersist);
  assert.equal(result.ack.ok, false);
  assert.equal(result.ack.reason, 'NOT_FOUND');
});

test('the snapshot carries correlation records alongside airspaces', () => {
  const ctx = makeCtx();
  const session = { controllerId: 'c-app', who: 'App1' };
  holding(ctx, session, ['OPS']);
  const strip = createOpsStrip(ctx, session);
  handleMessage(ctx, session, bindMsg({ flightDataId: strip.flightDataId, baseRev: 0 }), noopPersist);

  const snapshot = handleMessage(ctx, session, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: -1 }, noopPersist).ack;
  assert.equal(snapshot.answer, 'snapshot');
  assert.equal(snapshot.correlations.length, 1);
  assert.equal(snapshot.correlations[0].flightDataId, strip.flightDataId);
});

test('efsp-resync has no correlation branch — a reconnecting client gets the snapshot and the next tick', () => {
  // §5.6's "two paths only" is preserved because correlation never joins the
  // board-seq delta path (_handleResync's own reasoning for flight data records/Positions).
  const ctx = makeCtx();
  const session = { controllerId: 'c-app', who: 'App1' };
  holding(ctx, session, ['OPS']);
  createOpsStrip(ctx, session);

  const delta = handleMessage(ctx, session, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: 0, boardEpoch: ctx.boardStoreFor('INCIRLIK').epoch }, noopPersist).ack;
  assert.equal(delta.answer, 'delta');
  assert.equal(delta.correlations, undefined);
});

// ── F-103, the three op families the panel cannot attribute for itself ─────
//
// A refused Strip op is attributable client-side by recovering its pending
// Mutation. Correlation, MARSA and airspace ops are not registered as pending,
// so the only subject a refusal can have is what the ack carries back — and
// every rejection raised BEFORE a store was consulted carried no record at
// all. Each ack now echoes the id the client sent, refusals included.

test('an efsp-mutation-ack echoes the stripId it was about, even when it is refused before the Board is touched', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const strip = handleMessage(ctx, SESSION, createStripMsg(), noopPersist).ack.strip;
  // A session holding nothing — refused at the wire boundary, so no Strip
  // record comes back with it.
  const refused = handleMessage(ctx, { controllerId: 'nobody', who: 'Nobody' }, {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'OPS', stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'InvokeNla' },
  }, noopPersist);
  assert.equal(refused.ack.ok, false);
  assert.equal(refused.ack.reason, 'NOT_HOLDING_POSITION');
  assert.equal(refused.ack.strip, undefined, 'no Strip record — which is the whole problem');
  assert.equal(refused.ack.stripId, strip.stripId);
});

test('an efsp-correlation-ack echoes the flightDataId on every refusal path', () => {
  const ctx = makeCtx();
  const notPrimary = handleMessage(ctx, { controllerId: 'nobody', who: 'Nobody' }, {
    version: 1, type: 'efsp-correlation-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'AP', flightDataId: 'flight-data-abc', baseRev: 0, op: { kind: 'BindTrack', trackId: 't-1' },
  }, noopPersist);
  assert.equal(notPrimary.ack.reason, 'NOT_HOLDING_POSITION');
  assert.equal(notPrimary.ack.flightDataId, 'flight-data-abc');

  // And on the store's own refusal, where the record it would have carried
  // does not exist either.
  holding(ctx, SESSION, ['AP']);
  const unknownFlightData = handleMessage(ctx, SESSION, {
    version: 1, type: 'efsp-correlation-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'AP', flightDataId: 'flight-data-def', baseRev: 0, op: { kind: 'BindTrack', trackId: 't-1' },
  }, noopPersist);
  assert.equal(unknownFlightData.ack.ok, false);
  assert.equal(unknownFlightData.ack.flightDataId, 'flight-data-def');
});

test('an efsp-marsa-ack echoes the marsaId and the flights the op names', () => {
  const ctx = makeCtx(); // no marsaStore wired — the earliest refusal there is
  const declare = handleMessage(ctx, SESSION, {
    version: 1, type: 'efsp-marsa-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'AP',
    op: { kind: 'DeclareMarsa', participants: ['flight-data-tanker', 'flight-data-receiver'], declaringCallsign: 'SHELL71' },
  }, noopPersist);
  assert.equal(declare.ack.ok, false);
  assert.equal(declare.ack.marsa, undefined);
  assert.deepEqual(declare.ack.flightDataIds, ['flight-data-tanker', 'flight-data-receiver']);

  const remove = handleMessage(ctx, SESSION, {
    version: 1, type: 'efsp-marsa-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'AP', marsaId: 'marsa-77', baseRev: 3,
    op: { kind: 'RemoveParticipant', flightDataId: 'flight-data-receiver' },
  }, noopPersist);
  assert.equal(remove.ack.marsaId, 'marsa-77');
  assert.deepEqual(remove.ack.flightDataIds, ['flight-data-receiver']);
});

test('an efsp-airspace-ack echoes the airspaceId on refusal', () => {
  const ctx = makeCtx(); // no airspaceStore wired
  const refused = handleMessage(ctx, SESSION, {
    version: 1, type: 'efsp-airspace-mutation', clientMutationId: crypto.randomUUID(),
    actingPositionId: 'AP', airspaceId: 'MOA-EAST', baseRev: 0, op: { kind: 'ApproveActivation' },
  }, noopPersist);
  assert.equal(refused.ack.ok, false);
  assert.equal(refused.ack.airspace, undefined);
  assert.equal(refused.ack.airspaceId, 'MOA-EAST');
});

test('an efsp-positions-ack names the Facility it refused, not just that one was unknown', () => {
  const ctx = makeCtx();
  const refused = handleMessage(ctx, SESSION, { type: 'efsp-set-positions', facilityId: 'ATLANTIS', signedOn: ['OPS'] }, noopPersist);
  assert.equal(refused.ack.reason, 'VALIDATION_ERROR');
  assert.equal(refused.ack.facilityId, 'ATLANTIS');
});

// ── docs/adr/0081 (L27): one Board event, one broadcast ──────────────────

function createNamed(ctx, session, callsign) {
  const r = handleMessage(ctx, session, createStripMsg({ op: { ...createStripMsg().op, flightData: { ...createStripMsg().op.flightData, callsign } } }), noopPersist);
  assert.equal(r.ack.ok, true, JSON.stringify(r.ack));
  return r.ack.strip;
}

/** A client replica with efsp-state.js's semantics, the way tools/soak/shadow.js builds one. */
function replica() {
  const strips = new Map();
  let boardSeq = -1; let boardEpoch = null;
  return {
    strips,
    get boardSeq() { return boardSeq; },
    get boardEpoch() { return boardEpoch; },
    snapshot(msg) {
      strips.clear();
      for (const s of msg.strips) strips.set(s.stripId, { ...s });
      boardSeq = msg.boardSeqByFacility.INCIRLIK; boardEpoch = msg.boardEpochByFacility.INCIRLIK;
    },
    delta(msg) {
      for (const s of msg.strips.updated) strips.set(s.stripId, { ...s });
      for (const id of msg.strips.gone) strips.delete(id);
      if (Number.isFinite(msg.boardSeq)) boardSeq = msg.boardSeq;
      if (msg.boardEpoch) boardEpoch = msg.boardEpoch;
    },
    ack(msg) {
      if (msg.strip) strips.set(msg.strip.stripId, { ...msg.strip });
      if (Number.isFinite(msg.boardSeq)) boardSeq = msg.boardSeq;
      if (msg.boardEpoch) boardEpoch = msg.boardEpoch;
    },
    diff(board) {
      const out = [];
      const live = board.getAll().filter(s => s.state !== 'DROPPED');
      for (const t of live) {
        const m = strips.get(t.stripId);
        if (!m) out.push(`missing ${t.stripId}`);
        else if (m.rev !== t.rev || m.orderKey !== t.orderKey) out.push(`stale ${t.stripId}`);
      }
      for (const id of strips.keys()) if (!live.some(t => t.stripId === id)) out.push(`extra ${id}`);
      return out;
    },
  };
}

/** Four OPS Strips with keys forced so a MoveStrip between the first two exhausts and rebalances the Rack. */
function exhaustedRack(ctx) {
  holding(ctx, SESSION, ['OPS']);
  const a = createNamed(ctx, SESSION, 'AAA1111');
  const b = createNamed(ctx, SESSION, 'BBB2222');
  const c = createNamed(ctx, SESSION, 'CCC3333');
  const d = createNamed(ctx, SESSION, 'DDD4444');
  ctx.boardStoreFor('INCIRLIK').getStrip(a.stripId).orderKey = 'X';
  ctx.boardStoreFor('INCIRLIK').getStrip(b.stripId).orderKey = 'X0';
  ctx.boardStoreFor('INCIRLIK').getStrip(c.stripId).orderKey = 'Y';
  const move = {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'OPS',
    stripId: d.stripId, baseRev: ctx.boardStoreFor('INCIRLIK').getStrip(d.stripId).rev,
    op: { kind: 'MoveStrip', bayId: 'ops-proposed', rackId: 'main', afterStripId: a.stripId, beforeStripId: b.stripId },
  };
  return { a, b, c, d, move };
}

test('a Mutation that rebalances a Rack broadcasts every Strip it re-keyed', () => {
  const ctx = makeCtx();
  const { a, b, c, d, move } = exhaustedRack(ctx);
  const result = handleMessage(ctx, SESSION, move, noopPersist);
  assert.equal(result.ack.ok, true, JSON.stringify(result.ack));
  const sent = new Map(slot(result, 'primary').strips.updated.map(s => [s.stripId, s]));
  assert.equal(slot(result, 'primary').strips.updated[0].stripId, d.stripId, 'the addressed Strip leads');
  for (const id of [a.stripId, b.stripId, c.stripId, d.stripId]) {
    const truth = ctx.boardStoreFor('INCIRLIK').getStrip(id);
    assert.ok(sent.has(id), `${id} was re-keyed but not broadcast`);
    assert.equal(sent.get(id).orderKey, truth.orderKey);
    assert.equal(sent.get(id).rev, truth.rev);
    assert.equal(sent.get(id).facilityId, 'INCIRLIK', 'stamped like every other record');
  }
  assert.equal(new Set(slot(result, 'primary').strips.updated.map(s => s.stripId)).size, slot(result, 'primary').strips.updated.length, 'no Strip twice');
});

test('a refused Mutation broadcasts nothing and leaves nothing to drain', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const s = createNamed(ctx, SESSION, 'REF1');
  const r = handleMessage(ctx, SESSION, {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'OPS',
    stripId: s.stripId, baseRev: s.rev + 3, op: { kind: 'SetFlag', flag: 'offset', value: true },
  }, noopPersist);
  assert.equal(r.ack.ok, false);
  assert.equal(slot(r, 'primary'), undefined);
  assert.deepEqual(ctx.boardStoreFor('INCIRLIK').drainTouched(), []);
});

test('a replayed success returns the current Strip and produces no broadcast', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const s = createNamed(ctx, SESSION, 'RPLY1');
  const msg = {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'OPS',
    stripId: s.stripId, baseRev: s.rev, op: { kind: 'SetFlag', flag: 'offset', value: true },
  };
  const first = handleMessage(ctx, SESSION, msg, noopPersist);
  assert.equal(first.ack.ok, true);
  assert.ok(slot(first, 'primary'));
  const later = handleMessage(ctx, SESSION, {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'OPS',
    stripId: s.stripId, baseRev: first.ack.strip.rev, op: { kind: 'SetFlag', flag: 'flipped', value: true },
  }, noopPersist);
  assert.equal(later.ack.ok, true);
  let persisted = false;
  const replay = handleMessage(ctx, SESSION, msg, () => { persisted = true; });
  assert.equal(replay.ack.ok, true);
  assert.equal(replay.ack.strip.rev, later.ack.strip.rev, 'the current Strip');
  assert.equal(slot(replay, 'primary'), undefined);
  assert.equal(slot(replay, 'peer'), undefined);
  assert.equal(slot(replay, 'marsa'), undefined);
  assert.equal(persisted, false, 'nothing changed, so nothing is written');
});

// ── docs/adr/0081 (L27): the Board epoch ─────────────────────────────────

test('a resync with the current epoch and a seq inside the window gets a delta', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const before = ctx.boardStoreFor('INCIRLIK').currentSeq;
  const epoch = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: -1 }, noopPersist).ack.boardEpochByFacility.INCIRLIK;
  createNamed(ctx, SESSION, 'EPOCH1');
  const r = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: before, boardEpoch: epoch }, noopPersist);
  assert.equal(r.ack.answer, 'delta');
  assert.equal(r.ack.boardEpoch, epoch);
  assert.equal(r.ack.strips.updated.length, 1);
});

test('a resync with no epoch gets a snapshot', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const before = ctx.boardStoreFor('INCIRLIK').currentSeq;
  createNamed(ctx, SESSION, 'EPOCH2');
  const r = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: before }, noopPersist);
  assert.equal(r.ack.answer, 'snapshot');
});

test('a resync carrying the previous lifetime\'s epoch gets a snapshot, even when its seq is inside the new lifetime\'s window', () => {
  // L6's F2 exactly: the process restarts, the new lifetime's seq overtakes
  // the client's, and the window and rewound checks both pass.
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const doomed = createNamed(ctx, SESSION, 'GONE1');
  const oldEpoch = ctx.boardStoreFor('INCIRLIK').epoch;
  const oldSeq = ctx.boardStoreFor('INCIRLIK').currentSeq;

  // A new process restores the snapshot: a fresh ring, seq from zero.
  const ctx2 = makeCtx();
  ctx2.flightDataStore.restore(ctx.flightDataStore.snapshot());
  const snap = ctx.boardStoreFor('INCIRLIK').snapshot();
  snap.strips = snap.strips.filter(s => s.stripId !== doomed.stripId); // dropped and gone before the restart
  ctx2.boardStoreFor('INCIRLIK').restore(JSON.parse(JSON.stringify(snap)));
  assert.notEqual(ctx2.boardStoreFor('INCIRLIK').epoch, oldEpoch, 'a restore is a new lifetime');
  holding(ctx2, SESSION, ['OPS']);
  while (ctx2.boardStoreFor('INCIRLIK').currentSeq <= oldSeq + 1) createNamed(ctx2, SESSION, `NEW${ctx2.boardStoreFor('INCIRLIK').currentSeq}`);

  const r = handleMessage(ctx2, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: oldSeq, boardEpoch: oldEpoch }, noopPersist);
  assert.equal(r.ack.answer, 'snapshot');
  assert.ok(!r.ack.strips.some(s => s.stripId === doomed.stripId), 'the snapshot, not a delta, clears what the client should no longer show');
  // The same seq with the new lifetime's epoch is a delta.
  const ok = handleMessage(ctx2, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: oldSeq, boardEpoch: ctx2.boardStoreFor('INCIRLIK').epoch }, noopPersist);
  assert.equal(ok.ack.answer, 'delta');
});

test('resync from the seq the rebalancing broadcast advertised returns an empty delta and the client is correct', () => {
  const ctx = makeCtx();
  const client = replica();
  const { move } = exhaustedRack(ctx);
  client.snapshot(handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: -1 }, noopPersist).ack);
  assert.deepEqual(client.diff(ctx.boardStoreFor('INCIRLIK')), []);

  const result = handleMessage(ctx, SESSION, move, noopPersist);
  client.ack(result.ack);
  client.delta(slot(result, 'primary'));
  assert.deepEqual(client.diff(ctx.boardStoreFor('INCIRLIK')), [], 'the broadcast alone leaves the replica right');

  const r = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: client.boardSeq, boardEpoch: client.boardEpoch }, noopPersist);
  assert.equal(r.ack.answer, 'delta');
  assert.deepEqual(r.ack.strips.updated, []);
  assert.deepEqual(r.ack.strips.gone, []);
  client.delta(r.ack);
  assert.deepEqual(client.diff(ctx.boardStoreFor('INCIRLIK')), []);
});

test('a resync delta reports a Strip no longer on the Board as gone, once (the seam retention fills)', () => {
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const before = ctx.boardStoreFor('INCIRLIK').currentSeq;
  const archived = createNamed(ctx, SESSION, 'ARCH1');
  const dropped = createNamed(ctx, SESSION, 'DROP1');
  const kept = createNamed(ctx, SESSION, 'KEEP1');
  const d = handleMessage(ctx, SESSION, {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'OPS',
    stripId: dropped.stripId, baseRev: ctx.boardStoreFor('INCIRLIK').getStrip(dropped.stripId).rev, op: { kind: 'DropStrip' },
  }, noopPersist);
  assert.equal(d.ack.ok, true, JSON.stringify(d.ack));
  ctx.boardStoreFor('INCIRLIK')._strips.delete(archived.stripId); // what L24's archive will do

  const delta = ctx.boardStoreFor('INCIRLIK').getDeltaSince(before);
  assert.deepEqual(delta.gone, [archived.stripId]);
  const r = handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq: before, boardEpoch: ctx.boardStoreFor('INCIRLIK').epoch }, noopPersist);
  assert.equal(r.ack.answer, 'delta');
  assert.deepEqual(r.ack.strips.gone.slice().sort(), [archived.stripId, dropped.stripId].sort());
  assert.deepEqual(r.ack.strips.updated.map(s => s.stripId), [kept.stripId]);
});

// ── the resync window, pinned (SYNC W5-4: no golden reaches seq 900) ─────────

test('a resync from exactly RESYNC_RING_WINDOW (900) behind is a delta; one further behind is a snapshot', () => {
  assert.equal(RESYNC_RING_WINDOW, 900);
  const ctx = makeCtx();
  holding(ctx, SESSION, ['OPS']);
  const created = handleMessage(ctx, SESSION, createStripMsg(), noopPersist);
  assert.equal(created.ack.ok, true);
  const stripId = created.ack.strip.stripId;
  const epoch = created.ack.boardEpoch;
  for (let i = 0; i < 905; i++) {
    const strip = ctx.boardStoreFor('INCIRLIK').getStrip(stripId);
    const r = ctx.boardStoreFor('INCIRLIK').applyMutation({ clientMutationId: `w-${i}`, stripId, baseRev: strip.rev, op: { kind: 'SetFlag', flag: 'attention', value: i % 2 === 0 } }, 'OPS', 'controller-1');
    assert.equal(r.ok, true);
  }
  ctx.boardStoreFor('INCIRLIK').drainTouched();
  const current = ctx.boardStoreFor('INCIRLIK').currentSeq;
  assert.ok(current > 905);
  const answer = (lastBoardSeq, boardEpoch = epoch) => handleMessage(ctx, SESSION, { type: 'efsp-resync', facilityId: 'INCIRLIK', lastBoardSeq, boardEpoch }, noopPersist).ack;
  const atEdge = answer(current - RESYNC_RING_WINDOW);
  assert.equal(atEdge.answer, 'delta');
  assert.deepEqual(atEdge.strips.updated.map(s => s.stripId), [stripId], 'a Strip touched many times in the window is sent once');
  assert.equal(answer(current - RESYNC_RING_WINDOW - 1).answer, 'snapshot');
  assert.equal(answer(current).answer, 'delta');
  assert.deepEqual(answer(current).strips.updated, []);
  assert.equal(answer(current + 1).answer, 'snapshot', 'rewound');
  assert.equal(answer(current - 1, 'another-lifetime').answer, 'snapshot', 'epoch mismatch');
  assert.equal(answer(-1).answer, 'snapshot');
});
