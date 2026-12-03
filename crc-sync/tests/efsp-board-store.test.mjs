import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';

const { BoardStore } = await import('../src/efsp/board-store.js');
import { fullRules } from "./helpers/full-rules.mjs";
const { FlightDataStore } = await import('../src/efsp/flight-data-store.js');

// A minimal, deterministic `rules` fixture standing in for block-map.js /
// facility-config.js / nla.js / position-store.js (BoardStore takes the rules by
// dependency injection).
function makeRules(overrides = {}) {
  return {
    resolveBlockTarget: (blockId) => {
      if (blockId === '5') return { kind: 'flightData', path: 'identity.beaconAssigned' };
      if (blockId === '9E') return { kind: 'flightData', path: 'filed.remarks' };
      if (blockId === '7') return { kind: 'annotation' }; // pretend Block 7 is annotation-routed for this fixture
      if (blockId === 'UNKNOWN') return null;
      return { kind: 'annotation' };
    },
    bayImpliesState: (bayId) => {
      if (bayId === 'pending-clearance') return 'PENDING_CLEARANCE';
      if (bayId === 'runway-queue') return 'RUNWAY_QUEUE';
      return null;
    },
    computeNla: (strip) => {
      if (strip.state === 'PROPOSED') return { toState: 'PENDING_CLEARANCE' };
      if (strip.state === 'PENDING_CLEARANCE') return { toState: 'CLEARED' };
      if (strip.state === 'CLEARED') return { inhibited: 'hold in force' };
      return null;
    },
    isStaffed: (positionId) => positionId !== 'UNSTAFFED',
    consolidatedAt: (positionId) => (positionId === 'UNSTAFFED' ? 'COVER' : null),
    isValidState: (state) => ['PROPOSED', 'PENDING_CLEARANCE', 'CLEARED', 'RUNWAY_QUEUE', 'DEPARTED', 'DROPPED'].includes(state),
    ...overrides,
  };
}

function makeStore(rulesOverrides, { mutationLog = null } = {}) {
  const flightDataStore = new FlightDataStore();
  const wall = { t: Date.now(), now() { return this.t; } }; // a stepped wall clock (docs/adr/0096)
  const board = new BoardStore(flightDataStore, fullRules(makeRules(rulesOverrides)), { wallClock: wall, mutationLog });
  return { board, flightDataStore, wall };
}

function createMutation(overrides = {}) {
  return {
    clientMutationId: crypto.randomUUID(),
    op: {
      kind: 'CreateStrip',
      bayId: 'proposed', rackId: 'main',
      flightData: { callsign: 'VIPER1', aircraftType: 'F16', wakeCategory: 'M', departureAirport: 'LTAG', destinationAirport: 'LTAC', route: 'DCT', requestedAltitude: '250' },
    },
    ...overrides,
  };
}

function createStrip(board, actingPositionId = 'OPS', overrides = {}) {
  const result = board.applyMutation(createMutation(overrides), actingPositionId, actingPositionId);
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.strip;
}

function mutation(strip, op, overrides = {}) {
  return { clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op, ...overrides };
}

// ── CreateStrip ──────────────────────────────────────────────────────────

test('CreateStrip creates a Strip owned by the acting Position, with a minted flight data/beacon', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS');
  assert.equal(strip.ownerPositionId, 'OPS');
  assert.equal(strip.stripType, 'DEPARTURE');
  assert.equal(strip.state, 'PROPOSED');
  assert.equal(strip.rev, 1);
  assert.ok(strip.cid);
  assert.ok(strip.flightDataId);
});

test('CreateStrip appends new Strips at the end of the target Rack by default', () => {
  const { board } = makeStore();
  const a = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'AAA1111' } } });
  const b = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'BBB2222' } } });
  const rack = board.getRack('proposed', 'main');
  assert.deepEqual(rack.map(s => s.stripId), [a.stripId, b.stripId]);
});

test('CreateStrip with an invalid flight data seed (bad callsign) is rejected and creates no Strip', () => {
  const { board } = makeStore();
  const mut = createMutation({ op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'TOOLONGCALLSIGN' } } });
  const result = board.applyMutation(mut, 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(board.getAll().length, 0);
});

// ── Optimistic concurrency (baseRev / STALE_REV, defect D6) ────────────────

test('a Mutation with a stale baseRev is rejected and returns the current Strip', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const revAtCreation = strip.rev; // board-store returns/stores live references — snapshot the primitive now, before it mutates in place
  board.applyMutation(mutation(strip, { kind: 'SetFlag', flag: 'offset', value: true }), 'OPS', 'OPS');

  const staleResult = board.applyMutation(
    { clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: revAtCreation /* stale — real rev is now +1 */, op: { kind: 'SetFlag', flag: 'highlight', value: 'yellow' } },
    'OPS', 'OPS'
  );
  assert.equal(staleResult.ok, false);
  assert.equal(staleResult.reason, 'STALE_REV');
  assert.equal(staleResult.strip.rev, revAtCreation + 1); // current Strip, not the stale one
  assert.equal(staleResult.strip.flags.offset, true);
});

test('a Mutation against an unknown stripId returns NOT_FOUND', () => {
  const { board } = makeStore();
  const result = board.applyMutation(
    { clientMutationId: crypto.randomUUID(), stripId: 'does-not-exist', baseRev: 1, op: { kind: 'SetFlag', flag: 'offset', value: true } },
    'OPS', 'OPS'
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NOT_FOUND');
});

// ── Idempotent replay (clientMutationId, defect D7) ─────────────────────────

test('replaying a Mutation with the same clientMutationId does not double-apply', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const revAtCreation = strip.rev; // snapshot the primitive before it mutates in place
  const mut = mutation(strip, { kind: 'SetFlag', flag: 'offset', value: true });

  const r1 = board.applyMutation(mut, 'OPS', 'OPS');
  const r2 = board.applyMutation(mut, 'OPS', 'OPS'); // exact same clientMutationId, replayed
  assert.equal(r1.ok, true);
  // The original outcome, answered from the cache (docs/adr/0081): same
  // result, the Strip as it is now, flagged so efsp-ws.js broadcasts nothing.
  assert.equal(r2.ok, r1.ok);
  assert.equal(r2.replayed, true);
  assert.equal(r2.strip, board.getStrip(strip.stripId));
  assert.equal(board.getStrip(strip.stripId).rev, revAtCreation + 1); // only bumped once
});

test('idempotent replay works even for a Mutation that originally failed', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const badMut = mutation(strip, { kind: 'SetFlag', flag: 'not-a-real-flag', value: true });
  const r1 = board.applyMutation(badMut, 'OPS', 'OPS');
  const r2 = board.applyMutation(badMut, 'OPS', 'OPS');
  assert.equal(r1.ok, false);
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, r1.reason);
  assert.equal(r2.detail, r1.detail);
  assert.equal(r2.replayed, true);
});

// ── Ownership (guide §4.4 rule 2) ───────────────────────────────────────────

test('a Mutation from a Position that does not own the Strip is rejected as NOT_OWNER', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(mutation(strip, { kind: 'SetFlag', flag: 'offset', value: true }), 'GC', 'GC');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NOT_OWNER');
});

// ── MoveStrip + Bay-implies-state coupling ──────────────────────────────────

test('MoveStrip changes Bay/Rack placement and orderKey', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'MoveStrip', bayId: 'pending', rackId: 'main' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.bayId, 'pending');
  assert.ok(result.strip.orderKey);
});

test('MoveStrip into a Bay configured with bayImpliesState atomically sets the Strip state too, in one rev bump, when it is the strip\'s legal next state', () => {
  const { board } = makeStore();
  const strip = createStrip(board); // PROPOSED — fixture's legal next state is PENDING_CLEARANCE
  const revBefore = strip.rev;
  const result = board.applyMutation(mutation(strip, { kind: 'MoveStrip', bayId: 'pending-clearance', rackId: 'main' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'PENDING_CLEARANCE');
  assert.equal(result.strip.rev, revBefore + 1); // exactly one bump, not two
});

test('MoveStrip into a Bay whose implied state SKIPS AHEAD of the strip\'s legal next state is rejected outright, not silently applied — this is the doctrine-bypass bug: dragging must not let a Strip skip every NLA check (flight plan, beacon code, ...) that InvokeNla would have enforced', () => {
  const { board } = makeStore();
  const strip = createStrip(board); // PROPOSED — legal next state is PENDING_CLEARANCE, NOT RUNWAY_QUEUE
  const result = board.applyMutation(mutation(strip, { kind: 'MoveStrip', bayId: 'runway-queue', rackId: 'rwy-27' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'VALIDATION_ERROR');
  assert.equal(board.getStrip(strip.stripId).state, 'PROPOSED'); // untouched — the whole Mutation was rejected, not partially applied
  assert.equal(board.getStrip(strip.stripId).bayId, strip.bayId); // Bay/owner also untouched
});

test('MoveStrip into a Bay whose implied state matches the strip\'s legal next state, but that transition is currently INHIBITED, is rejected with the inhibit reason', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'SetState', toState: 'CLEARED' }), 'OPS', 'OPS'); // fixture: CLEARED's next transition is inhibited ("hold in force")
  const cleared = board.getStrip(strip.stripId);
  const result = board.applyMutation(mutation(cleared, { kind: 'MoveStrip', bayId: 'runway-queue', rackId: 'rwy-27' }), 'OPS', 'OPS');
  // Neither bay implies CLEARED's own state, nor is there a legal next
  // transition to compare against — computeNla returns {inhibited:...}
  // for CLEARED regardless of target Bay, so this is rejected as inhibited.
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NLA_INHIBITED');
  assert.equal(result.detail, 'hold in force');
});

test('MoveStrip into a Bay with no implied state leaves the Strip state unchanged', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'MoveStrip', bayId: 'pending', rackId: 'main' }), 'OPS', 'OPS');
  assert.equal(result.strip.state, strip.state);
});

test('MoveStrip resolves orderKey between explicit afterStripId/beforeStripId neighbors', () => {
  const { board } = makeStore();
  const a = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'AAA1111' } } });
  const b = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'BBB2222' } } });
  const c = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'CCC3333' } } });
  // Move c between a and b.
  const result = board.applyMutation(
    mutation(c, { kind: 'MoveStrip', bayId: 'proposed', rackId: 'main', afterStripId: a.stripId, beforeStripId: b.stripId }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, true);
  const rack = board.getRack('proposed', 'main');
  assert.deepEqual(rack.map(s => s.stripId), [a.stripId, c.stripId, b.stripId]);
});

test('MoveStrip triggers a Rack rebalance transparently when orderKey headroom is exhausted', () => {
  const { board } = makeStore();
  const a = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'AAA1111' } } });
  const b = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'BBB2222' } } });

  // Force b's orderKey into the exact "a + minDigit" exhaustion shape by
  // repeatedly moving b to sit directly after a until we can't any more —
  // simpler: directly manipulate via many MoveStrip-before-b calls isn't
  // deterministic given jitter, so instead assert the *mechanism* works by
  // moving a third strip between two strips whose keys are already forced
  // adjacent through repeated inserts, and confirming the Rack stays sorted
  // no matter how many times we insert at the same tight slot.
  let prev = a, mid = b;
  for (let i = 0; i < 40; i++) {
    const c = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'C' + i.toString().padStart(6, '0') } } });
    const result = board.applyMutation(
      mutation(c, { kind: 'MoveStrip', bayId: 'proposed', rackId: 'main', afterStripId: prev.stripId, beforeStripId: mid.stripId }),
      'OPS', 'OPS'
    );
    assert.equal(result.ok, true, `insertion ${i} failed: ${JSON.stringify(result)}`);
    mid = result.strip;
  }
  const rack = board.getRack('proposed', 'main');
  const keys = rack.map(s => s.orderKey);
  assert.deepEqual(keys, [...keys].sort());
});

test('MoveStrip between two Strips whose orderKeys already collide (a real, if rare, outcome of order-key.js\'s jitter — guide §5.4) rebalances transparently instead of crashing — the exact production scenario that took the whole server down before this fix', () => {
  const { board } = makeStore();
  const a = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'AAA1111' } } });
  const b = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'BBB2222' } } });
  const c = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'CCC3333' } } });

  // Force the exact production crash shape directly (a jitter collision is
  // ~1-in-62 and not worth relying on real randomness to reproduce) — a
  // and b end up with the IDENTICAL orderKey "V", matching the actual
  // crash log ("keyBetween requires a < b (got \"V\", \"V\")").
  board.getStrip(a.stripId).orderKey = 'V';
  board.getStrip(b.stripId).orderKey = 'V';

  const result = board.applyMutation(
    mutation(c, { kind: 'MoveStrip', bayId: 'proposed', rackId: 'main', afterStripId: a.stripId, beforeStripId: b.stripId }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, true, JSON.stringify(result));

  const rack = board.getRack('proposed', 'main');
  const keys = rack.map(s => s.orderKey);
  assert.equal(new Set(keys).size, keys.length, 'orderKeys must all be distinct after the transparent rebalance');
});

test('applyMutation never propagates an unexpected exception — it rejects the one Mutation instead of crashing the process, regardless of where the exception originates', () => {
  const flightDataStore = new FlightDataStore();
  const board = new BoardStore(flightDataStore, fullRules(makeRules({
    resolveBlockTarget: () => { throw new Error('boom — simulated unexpected failure deep in a rule'); },
  })));
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '9E', value: 'x' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'INTERNAL_ERROR');
  // The store itself is still alive and usable afterward — a caught
  // exception on one Mutation must not leave internal state corrupted.
  const after = board.applyMutation(mutation(board.getStrip(strip.stripId), { kind: 'SetFlag', flag: 'offset', value: true }), 'OPS', 'OPS');
  assert.equal(after.ok, true);
});

// ── SetBlock: flight-data-routed and annotation-routed ──────────────────────────────

test('SetBlock routed to an flightData path writes through flight-data-store and bumps the Strip rev too', () => {
  const { board, flightDataStore } = makeStore();
  const strip = createStrip(board);
  const revBefore = strip.rev; // snapshot the primitive — `strip` and `result.strip` below are the same live object
  const result = board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '9E', value: 'NORDO PRACTICE' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(flightDataStore.getFlightData(strip.flightDataId).filed.remarks, 'NORDO PRACTICE');
  assert.equal(result.strip.rev, revBefore + 1);
});

test('SetBlock routed to beaconAssigned refuses a code another flight holds, naming it (V26-PLAN-1 Task 2b, replacing D23\'s warning)', () => {
  const { board, flightDataStore } = makeStore();
  const a = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'AAA1111' } } });
  const b = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'BBB2222' } } });
  const aCode = flightDataStore.getFlightData(a.flightDataId).identity.beaconAssigned;

  const result = board.applyMutation(mutation(b, { kind: 'SetBlock', blockId: '5', value: aCode }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'CODE_IN_USE');
  assert.equal(result.detail, 'AAA1111');
  assert.notEqual(flightDataStore.getFlightData(b.flightDataId).identity.beaconAssigned, aCode);
});

test('SetBlock routed to an flightData path fails cleanly on invalid input (reserved beacon code) and does not bump rev', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const revBefore = strip.rev; // snapshot the primitive — board.getStrip() below returns the same live object as `strip`, so comparing them directly would be a tautology regardless of correctness
  const result = board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '5', value: '7700' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(board.getStrip(strip.stripId).rev, revBefore);
});

// ── WP4A: SetBlock routed to airspace-owner (§4.6.4), docs/adr/0018 ──────

test('SetBlock routed to airspace-owner writes through flight-data-store\'s dedicated setAirspaceOwner, not the generic setField path', () => {
  const { board, flightDataStore } = makeStore({
    resolveBlockTarget: (blockId) => (blockId === '24A' ? { kind: 'airspace-owner' } : null),
  });
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '24A', value: 'USING_AGENCY' }), 'OPS', 'OPS');
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(flightDataStore.getFlightData(strip.flightDataId).airspace.owner, 'USING_AGENCY');
});

test('SetBlock routed to airspace-owner rejects a boolean value and surfaces the detail message (defect D15)', () => {
  const { board } = makeStore({
    resolveBlockTarget: (blockId) => (blockId === '24A' ? { kind: 'airspace-owner' } : null),
  });
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '24A', value: true }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'VALIDATION_ERROR');
  assert.match(result.detail, /direction/);
});

test('SetBlock on an unknown blockId is rejected as VALIDATION_ERROR', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: 'UNKNOWN', value: 'x' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'VALIDATION_ERROR');
});

test('SetBlock routed to an annotation appends an ACTIVE entry and marks the prior one SUPERSEDED, never STRUCK', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '7', value: '250' }), 'OPS', 'OPS');
  const afterFirst = board.getStrip(strip.stripId);
  const r2 = board.applyMutation(mutation(afterFirst, { kind: 'SetBlock', blockId: '7', value: '270' }), 'OPS', 'OPS');

  const cell = r2.strip.annotations['7'];
  assert.equal(cell.entries.length, 2);
  assert.equal(cell.entries[0].value, '250');
  assert.equal(cell.entries[0].status, 'SUPERSEDED');
  assert.equal(cell.entries[1].value, '270');
  assert.equal(cell.entries[1].status, 'ACTIVE');
});

test('confirmVacated marks the active annotation entry STRUCK, not SUPERSEDED, and appends nothing new', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '7', value: '250' }), 'OPS', 'OPS');
  const afterFirst = board.getStrip(strip.stripId);
  const r2 = board.applyMutation(mutation(afterFirst, { kind: 'SetBlock', blockId: '7', value: null, confirmVacated: true }), 'OPS', 'OPS');

  const cell = r2.strip.annotations['7'];
  assert.equal(cell.entries.length, 1); // no new entry appended
  assert.equal(cell.entries[0].status, 'STRUCK');
});

test('confirmVacated with no active entry to strike is rejected', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '7', value: null, confirmVacated: true }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
});

// ── SetFlag ──────────────────────────────────────────────────────────────

test('SetFlag sets one of the four paper-gesture flags in a single Mutation (§7.3 one-input cost ceiling)', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  for (const [flag, value] of [['offset', true], ['flipped', true], ['highlight', 'yellow'], ['attention', 'red']]) {
    const s = board.getStrip(strip.stripId);
    const result = board.applyMutation(mutation(s, { kind: 'SetFlag', flag, value }), 'OPS', 'OPS');
    assert.equal(result.ok, true, flag);
    assert.equal(result.strip.flags[flag], value);
  }
});

test('SetFlag rejects an unknown flag name', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetFlag', flag: 'bogus', value: true }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
});

// ── SetState / InvokeNla ────────────────────────────────────────────────────

test('SetState is a direct path, independent of InvokeNla (§3.5 rule 4)', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetState', toState: 'DEPARTED' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'DEPARTED');
});

test('SetState rejects a state unknown to isValidState when the rule is supplied', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'SetState', toState: 'NOT_A_REAL_STATE' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
});

test('InvokeNla applies computeNla\'s toState when not inhibited', () => {
  const { board } = makeStore();
  const strip = createStrip(board); // state: PROPOSED, fixture computeNla returns PENDING_CLEARANCE
  const result = board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'PENDING_CLEARANCE');
});

test('InvokeNla returns NLA_INHIBITED with the reason, and does not change state, when inhibited', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'SetState', toState: 'CLEARED' }), 'OPS', 'OPS');
  const cleared = board.getStrip(strip.stripId);
  const result = board.applyMutation(mutation(cleared, { kind: 'InvokeNla' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NLA_INHIBITED');
  assert.equal(result.detail, 'hold in force');
  assert.equal(board.getStrip(strip.stripId).state, 'CLEARED');
});

test('InvokeNla with no NLA defined for the current state is inhibited generically', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'SetState', toState: 'DEPARTED' }), 'OPS', 'OPS'); // fixture computeNla returns null for DEPARTED
  const departed = board.getStrip(strip.stripId);
  const result = board.applyMutation(mutation(departed, { kind: 'InvokeNla' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NLA_INHIBITED');
});

// ── InvokeNla double-tap guard + Undo (guide §3.5 rules 3 and 5) ────────────

test('a second InvokeNla within 400ms is discarded (idempotent), not applied a second time', () => {
  const { board } = makeStore();
  const strip = createStrip(board); // PROPOSED -> PENDING_CLEARANCE on first InvokeNla
  const r1 = board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS'); // mutation() mints a fresh clientMutationId
  assert.equal(r1.strip.state, 'PENDING_CLEARANCE');

  // A second, DIFFERENT clientMutationId (simulating an actual double-tap,
  // not a replay) against the now-current rev, within the 400ms window.
  const afterFirst = board.getStrip(strip.stripId);
  const r2 = board.applyMutation(
    { clientMutationId: crypto.randomUUID(), stripId: afterFirst.stripId, baseRev: afterFirst.rev, op: { kind: 'InvokeNla' } },
    'OPS', 'OPS'
  );
  assert.equal(r2.ok, true);
  assert.equal(r2.strip.state, 'PENDING_CLEARANCE'); // unchanged — not advanced to CLEARED
});

test('InvokeNla after the 400ms window applies normally', async () => {
  // The shared fixture's computeNla only defines PROPOSED and CLEARED;
  // this test needs a second real transition (PENDING_CLEARANCE ->
  // CLEARED) to prove the SECOND call actually re-applied rather than
  // just happening to no-op — supply a fuller local override.
  const { board, wall } = makeStore({
    computeNla: (strip) => {
      if (strip.state === 'PROPOSED') return { toState: 'PENDING_CLEARANCE' };
      if (strip.state === 'PENDING_CLEARANCE') return { toState: 'CLEARED' };
      return null;
    },
  });
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS');

  wall.t += 420; // the double-tap guard lapses

  const afterFirst = board.getStrip(strip.stripId);
  const result = board.applyMutation(mutation(afterFirst, { kind: 'InvokeNla' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'CLEARED');
});

test('Undo reverts an NLA transition named by its actionId (docs/adr/0100)', () => {
  const { board } = makeStore();
  const strip = createStrip(board); // PROPOSED
  const nla = board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS'); // -> PENDING_CLEARANCE
  assert.equal(board.getStrip(strip.stripId).state, 'PENDING_CLEARANCE');
  assert.equal(nla.undoable.windowMs, 10_000);

  const result = board.applyMutation(mutation(board.getStrip(strip.stripId), { kind: 'Undo', actionId: nla.undoable.actionId }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'PROPOSED');
});

test('Undo without an actionId is refused; an unknown one is UNDO_UNAVAILABLE', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  assert.equal(board.applyMutation(mutation(strip, { kind: 'Undo' }), 'OPS', 'OPS').reason, 'VALIDATION_ERROR');
  assert.equal(board.applyMutation(mutation(strip, { kind: 'Undo', actionId: 'nope' }), 'OPS', 'OPS').reason, 'UNDO_UNAVAILABLE');
});

test('an action is undone once — a second Undo of it is UNDO_UNAVAILABLE', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const nla = board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS');
  const undo = { kind: 'Undo', actionId: nla.undoable.actionId };
  assert.equal(board.applyMutation(mutation(board.getStrip(strip.stripId), undo), 'OPS', 'OPS').ok, true);
  const result = board.applyMutation(mutation(board.getStrip(strip.stripId), undo), 'OPS', 'OPS');
  assert.equal(result.reason, 'UNDO_UNAVAILABLE');
});

// ── Transfer-shaped NLA transitions (Phase 2, docs/adr/0007) ────────────
// computeNla() can return {toState, transferTo} — e.g. DEPARTED's real
// Hand Off to AP — routing through the exact same atomic _applyTransferStrip
// a controller-initiated drag transfer uses, not a separate path.

function makeTransferNlaRules(overrides = {}) {
  return {
    resolveBlockTarget: () => ({ kind: 'annotation' }),
    bayImpliesState: (bayId) => (bayId === 'ap-departures' ? 'HANDED_OFF' : null),
    bayForImpliedState: (positionId, state) =>
      (positionId === 'AP' && state === 'HANDED_OFF' ? { bayId: 'ap-departures', rackIds: ['main'] } : null),
    computeNla: (strip) => (strip.state === 'DEPARTED' ? { toState: 'HANDED_OFF', transferTo: 'AP' } : null),
    isStaffed: (positionId) => positionId === 'AP',
    consolidatedAt: () => null,
    isValidState: () => true,
    ...overrides,
  };
}

test('a transfer-shaped InvokeNla changes owner, Bay, and state atomically, in one Mutation', () => {
  const flightDataStore = new FlightDataStore();
  const board = new BoardStore(flightDataStore, fullRules(makeTransferNlaRules()));
  const strip = createStrip(board, 'LC', { op: { ...createMutation().op, bayId: 'lc-airborne', rackId: 'main' } });
  board.applyMutation({ clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'SetState', toState: 'DEPARTED' } }, 'LC', 'LC');
  const departed = board.getStrip(strip.stripId);

  const result = board.applyMutation(mutation(departed, { kind: 'InvokeNla' }), 'LC', 'LC');
  assert.equal(result.ok, true);
  assert.equal(result.strip.ownerPositionId, 'AP');
  assert.equal(result.strip.bayId, 'ap-departures');
  assert.equal(result.strip.state, 'HANDED_OFF');
});

test('a transfer-shaped InvokeNla to an unstaffed, uncovered Position is rejected via _applyTransferStrip\'s own staffing gate, and the Strip stays with the sender — defense in depth even when computeNla itself doesn\'t pre-check staffing (the real nla.js does; this fixture deliberately doesn\'t, to exercise board-store.js\'s own gate)', () => {
  const flightDataStore = new FlightDataStore();
  const board = new BoardStore(flightDataStore, fullRules(makeTransferNlaRules({ isStaffed: () => false, consolidatedAt: () => null })));
  const strip = createStrip(board, 'LC', { op: { ...createMutation().op, bayId: 'lc-airborne', rackId: 'main' } });
  board.applyMutation({ clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'SetState', toState: 'DEPARTED' } }, 'LC', 'LC');
  const departed = board.getStrip(strip.stripId);

  const result = board.applyMutation(mutation(departed, { kind: 'InvokeNla' }), 'LC', 'LC');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NO_RECEIVING_POSITION');
  assert.equal(board.getStrip(strip.stripId).ownerPositionId, 'LC');
});

test('a transfer-shaped InvokeNla is undoable by the sender, not the receiver (docs/adr/0100 §5, superseding ADR 0009)', () => {
  const flightDataStore = new FlightDataStore();
  const board = new BoardStore(flightDataStore, fullRules(makeTransferNlaRules({ isStaffed: (p) => p === 'AP' || p === 'LC' })));
  const strip = createStrip(board, 'LC', { op: { ...createMutation().op, bayId: 'lc-airborne', rackId: 'main' } });
  board.applyMutation({ clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'SetState', toState: 'DEPARTED' } }, 'LC', 'LC');
  const departed = board.getStrip(strip.stripId);
  const nla = board.applyMutation(mutation(departed, { kind: 'InvokeNla' }), 'LC', 'LC');

  const handedOff = board.getStrip(strip.stripId);
  const undo = { kind: 'Undo', actionId: nla.undoable.actionId };
  assert.equal(board.applyMutation(mutation(handedOff, undo), 'AP', 'AP').reason, 'PERMISSION_DENIED');
  const back = board.applyMutation(mutation(handedOff, undo), 'LC', 'LC');
  assert.equal(back.ok, true);
  assert.deepEqual([back.strip.ownerPositionId, back.strip.bayId, back.strip.state], ['LC', 'lc-airborne', 'DEPARTED']);
});

test('a later TransferStrip by the same Facility is voided when the NLA before it is undone; the receiver cannot undo the NLA', () => {
  const { board } = makeStore({
    bayImpliesState: () => null, // the destination Bay in this test implies no state, so the transfer is a pure ownership move
  });
  const strip = createStrip(board); // PROPOSED
  const nla = board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS'); // -> PENDING_CLEARANCE
  const afterNla = board.getStrip(strip.stripId);
  const transfer = board.applyMutation(mutation(afterNla, { kind: 'TransferStrip', toPositionId: 'MANNED', bayId: 'somewhere', rackId: 'main' }), 'OPS', 'OPS');
  const afterTransfer = board.getStrip(strip.stripId);

  const undo = { kind: 'Undo', actionId: nla.undoable.actionId };
  assert.equal(board.applyMutation(mutation(afterTransfer, undo), 'MANNED', 'MANNED').reason, 'PERMISSION_DENIED');
  const result = board.applyMutation(mutation(afterTransfer, undo), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'PROPOSED');
  assert.equal(result.strip.ownerPositionId, 'OPS');
  assert.deepEqual(result.voided.map(v => v.clientMutationId), [transfer.undoable.actionId]);
});

// ── Per-State authority (guide §3.4 "normally owned by", permission.js's
// canActOnState) — checked in ADDITION to raw ownership. The hazard this
// closes: a Position that legitimately OWNS a Strip (nothing transfers
// ownership automatically) could otherwise invoke ANY NLA on it, including
// ones that are doctrinally another Position's job — e.g. OPS pressing
// "Mark Cleared" on a Strip it created and simply never handed to CD.

function makeStateOwnerRules(overrides = {}) {
  return {
    canActOnState: (actingPositionId, stripType, state) => {
      const owners = { PROPOSED: ['OPS'], PENDING_CLEARANCE: ['CD'], CLEARED: ['CD'] };
      return !!owners[state] && owners[state].includes(actingPositionId);
    },
    bayImpliesState: (bayId) => {
      if (bayId === 'pending-clearance') return 'PENDING_CLEARANCE';
      if (bayId === 'cleared') return 'CLEARED';
      return null;
    },
    computeNla: (strip) => {
      if (strip.state === 'PROPOSED') return { toState: 'PENDING_CLEARANCE' };
      if (strip.state === 'PENDING_CLEARANCE') return { toState: 'CLEARED' };
      return null;
    },
    resolveBlockTarget: () => ({ kind: 'annotation' }),
    isStaffed: () => true,
    consolidatedAt: () => null,
    isValidState: () => true,
    ...overrides,
  };
}

function makeStateOwnerStore(rulesOverrides) {
  const flightDataStore = new FlightDataStore();
  const board = new BoardStore(flightDataStore, fullRules(makeStateOwnerRules(rulesOverrides)));
  return { board, flightDataStore };
}

test('InvokeNla succeeds for the Position that IS the current state\'s normal owner', () => {
  const { board } = makeStateOwnerStore();
  const strip = createStrip(board, 'OPS'); // PROPOSED, owned by OPS — OPS owns PROPOSED per this fixture
  const result = board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'PENDING_CLEARANCE');
});

test('InvokeNla is rejected PERMISSION_DENIED for a Position that owns the Strip but is NOT the current state\'s normal owner — the exact hazard: OPS still holds a PENDING_CLEARANCE Strip it never transferred to CD, and must not be able to advance it', () => {
  const { board } = makeStateOwnerStore();
  const strip = createStrip(board, 'OPS'); // PROPOSED, still owned by OPS
  // SetState (the direct/admin path, §3.5 rule 4) simulates "OPS legitimately
  // advanced this via Send to Clearance a moment ago" without exercising
  // InvokeNla's own 400ms double-tap guard, which would otherwise discard a
  // second back-to-back InvokeNla call as a no-op before this test's real
  // assertion — a different mechanism than the one under test here.
  board.applyMutation({ clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'SetState', toState: 'PENDING_CLEARANCE' } }, 'OPS', 'OPS');
  const pending = board.getStrip(strip.stripId);
  assert.equal(pending.ownerPositionId, 'OPS'); // still OPS — nothing transfers ownership automatically

  const result = board.applyMutation(mutation(pending, { kind: 'InvokeNla' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'PERMISSION_DENIED');
  assert.match(result.detail, /PENDING_CLEARANCE/);
  assert.equal(board.getStrip(strip.stripId).state, 'PENDING_CLEARANCE'); // unchanged
});

test('the legitimate owner (CD) CAN advance a PENDING_CLEARANCE Strip it actually owns', () => {
  const { board } = makeStateOwnerStore();
  // SetState is owner-checked (docs/adr/0080): OPS owns PROPOSED, so OPS sets
  // the state and hands the Strip to CD, which then owns PENDING_CLEARANCE.
  const strip = createStrip(board, 'OPS');
  board.applyMutation({ clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'SetState', toState: 'PENDING_CLEARANCE' } }, 'OPS', 'OPS');
  const setUp = board.getStrip(strip.stripId);
  board.applyMutation(mutation(setUp, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'somewhere', rackId: 'main' }), 'OPS', 'OPS');
  const pending = board.getStrip(strip.stripId);
  assert.equal(pending.ownerPositionId, 'CD');

  const result = board.applyMutation(mutation(pending, { kind: 'InvokeNla' }), 'CD', 'CD');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'CLEARED');
});

test('the SAME authority gate applies to the drag path (MoveStrip into an implied-state Bay), not just the NLA button — closing the trivial bypass guide §3.5 rule 4 would otherwise leave open', () => {
  const { board } = makeStateOwnerStore();
  const strip = createStrip(board, 'OPS'); // PROPOSED
  board.applyMutation(mutation(strip, { kind: 'InvokeNla' }), 'OPS', 'OPS'); // legit: OPS -> PENDING_CLEARANCE
  const pending = board.getStrip(strip.stripId);

  // OPS attempts to drag the still-OPS-owned Strip directly into a Bay
  // implying CLEARED — the same "Mark Cleared" advance, just via drag
  // instead of the button.
  const result = board.applyMutation(mutation(pending, { kind: 'MoveStrip', bayId: 'cleared', rackId: 'main' }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'PERMISSION_DENIED');
  assert.equal(board.getStrip(strip.stripId).state, 'PENDING_CLEARANCE'); // unchanged
});

test('without a canActOnState rule supplied, this gate is simply skipped (opt-in hook, existing fixtures/tests unaffected)', () => {
  const { board } = makeStore(); // the module's default fixture — no canActOnState defined
  const strip = createStrip(board, 'OPS');
  // SetState for setup, not a second InvokeNla — avoids the unrelated
  // 400ms double-tap guard, which would make this test pass for the wrong
  // reason (a discarded double-tap also returns ok:true).
  board.applyMutation({ clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'SetState', toState: 'PENDING_CLEARANCE' } }, 'OPS', 'OPS');
  const pending = board.getStrip(strip.stripId);
  const result = board.applyMutation(mutation(pending, { kind: 'InvokeNla' }), 'OPS', 'OPS'); // fixture's computeNla: PENDING_CLEARANCE -> CLEARED
  assert.equal(result.ok, true);
});

// ── TransferStrip: staffing gating + consolidation chain (guide §4.5) ──────────

test('TransferStrip to a staffed Position succeeds and changes owner + Bay/Rack atomically', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'pending-clearance', rackId: 'main' }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, true);
  assert.equal(result.strip.ownerPositionId, 'CD');
  assert.equal(result.strip.bayId, 'pending-clearance');
  assert.equal(result.routedTo, null);
});

test('TransferStrip into a Bay configured with bayImpliesState atomically sets the Strip state too, in one rev bump, when it is the strip\'s legal next state', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS'); // PROPOSED — fixture's legal next state is PENDING_CLEARANCE
  const revBefore = strip.rev;
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'pending-clearance', rackId: 'main' }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'PENDING_CLEARANCE');
  assert.equal(result.strip.ownerPositionId, 'CD');
  assert.equal(result.strip.rev, revBefore + 1); // exactly one bump, not two
});

test('TransferStrip into a Bay whose implied state SKIPS AHEAD of the strip\'s legal next state is rejected outright — the exact self-coordination bug: a single controller holding both sides (or two controllers) must not be able to drag a Strip past every doctrine check NLA would enforce', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS'); // PROPOSED — legal next state is PENDING_CLEARANCE, NOT RUNWAY_QUEUE
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'runway-queue', rackId: 'rwy-27' }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'VALIDATION_ERROR');
  const stillWithOps = board.getStrip(strip.stripId);
  assert.equal(stillWithOps.state, 'PROPOSED');
  assert.equal(stillWithOps.ownerPositionId, 'OPS'); // ownership untouched too — the whole Mutation was rejected, nothing partially applied
});

test('TransferStrip into a Bay with no implied state leaves the Strip state unchanged', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'coordination', rackId: 'main' }),
    'OPS', 'OPS'
  );
  assert.equal(result.strip.state, strip.state);
});

test('TransferStrip to an unstaffed Position with no consolidating Position is rejected with NO_RECEIVING_POSITION and the Strip stays with the sender', () => {
  const { board } = makeStore({ consolidatedAt: () => null });
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'UNSTAFFED', bayId: 'x', rackId: 'y' }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NO_RECEIVING_POSITION');
  assert.equal(board.getStrip(strip.stripId).ownerPositionId, 'OPS');
});

test('TransferStrip to an unstaffed Position with a staffed hat-taker is delivered there with UNSTAFFED_RECEIVER (docs/adr/0110 §4)', () => {
  const { board } = makeStore(); // fixture: UNSTAFFED is offered to COVER, and COVER is staffed
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'UNSTAFFED', bayId: 'x', rackId: 'y' }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, true);
  assert.equal(result.strip.ownerPositionId, 'UNSTAFFED');
  assert.equal(result.routedTo, null);
  assert.deepEqual(result.warnings.map(w => w.code), ['UNSTAFFED_RECEIVER']);
  assert.match(result.warnings[0].detail, /offered to COVER/);
});

test('TransferStrip to an unstaffed handBack source is routed to its staffed target and reports routedTo (TACTICAL, docs/adr/0110 decision 7)', () => {
  const { board } = makeStore({ handBackTo: (id) => (id === 'UNSTAFFED' ? 'COVER' : null) });
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'UNSTAFFED', bayId: 'x', rackId: 'y' }),
    'OPS', 'OPS'
  );
  assert.equal(result.ok, true);
  assert.equal(result.strip.ownerPositionId, 'COVER');
  assert.equal(result.routedTo, 'COVER');
});

test('TransferStrip is itself owner-gated — a non-owning Position cannot initiate it', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'x', rackId: 'y' }),
    'GC', 'GC'
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NOT_OWNER');
});

// ── reassignPositionStrips — system-initiated, consolidation routing (guide §4.8.6 rule 2) ──

test('reassignPositionStrips moves every non-DROPPED Strip owned by the vacated Position to the consolidating Position', () => {
  const { board } = makeStore();
  const a = createStrip(board, 'GC', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'AAA1111' } } });
  const b = createStrip(board, 'GC', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'BBB2222' } } });

  const reassigned = board.reassignPositionStrips('GC', 'LC');
  assert.deepEqual(reassigned.sort(), [a.stripId, b.stripId].sort());
  assert.equal(board.getStrip(a.stripId).ownerPositionId, 'LC');
  assert.equal(board.getStrip(b.stripId).ownerPositionId, 'LC');
});

test('reassignPositionStrips leaves a DROPPED Strip untouched (it is not stranded traffic)', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'GC');
  board.applyMutation(mutation(strip, { kind: 'DropStrip', reason: 'x' }), 'GC', 'GC');

  const reassigned = board.reassignPositionStrips('GC', 'LC');
  assert.deepEqual(reassigned, []);
  assert.equal(board.getStrip(strip.stripId).ownerPositionId, 'GC'); // unchanged
});

test('reassignPositionStrips is recorded in the mutation log as a system action, not attributed to any acting Position', () => {
  const recorded = [];
  const { board } = makeStore(undefined, { mutationLog: { record: (entry) => recorded.push(entry) } });
  createStrip(board, 'GC');
  recorded.length = 0;

  board.reassignPositionStrips('GC', 'LC');
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].op, 'SystemReassign');
  assert.equal(recorded[0].actingPositionId, null);
  assert.equal(recorded[0].actorId, 'system');
  assert.equal(recorded[0].before.ownerPositionId, 'GC');
  assert.equal(recorded[0].after.ownerPositionId, 'LC');
});

test('reassignPositionStrips with nothing owned by the source Position returns an empty array and touches nothing', () => {
  const { board } = makeStore();
  const reassigned = board.reassignPositionStrips('GC', 'LC');
  assert.deepEqual(reassigned, []);
});

test('TransferStrip stamps selfCoordinated=true when isSelfCoordinated says the sender also holds the destination Position', () => {
  const { board } = makeStore({ isSelfCoordinated: (by, toPositionId) => by === 'controller-A' && toPositionId === 'CD' });
  const strip = createStrip(board, 'OPS');
  const result = board.applyMutation(
    mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'x', rackId: 'y' }),
    'OPS', 'controller-A'
  );
  assert.equal(result.ok, true);
  assert.equal(result.selfCoordinated, true);
});

test('a self-coordinated TransferStrip is recorded distinctly in the mutation log, never silently collapsed (defect D20)', () => {
  const recorded = [];
  const { board } = makeStore({ isSelfCoordinated: () => true }, { mutationLog: { record: (entry) => recorded.push(entry) } });

  const strip = createStrip(board, 'OPS');
  recorded.length = 0;
  board.applyMutation(mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'x', rackId: 'y' }), 'OPS', 'controller-A');

  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].selfCoordinated, true);
});

test('a two-party TransferStrip (isSelfCoordinated=false) is recorded as such, not conflated with a self-coordinated one', () => {
  const recorded = [];
  const { board } = makeStore({ isSelfCoordinated: () => false }, { mutationLog: { record: (entry) => recorded.push(entry) } });

  const strip = createStrip(board, 'OPS');
  recorded.length = 0;
  board.applyMutation(mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'x', rackId: 'y' }), 'OPS', 'controller-A');

  assert.equal(recorded[0].selfCoordinated, false);
});

// ── Per-acting-Position permission (guide §4.8.4, defect D21) ──────────────

test('when a canMutate rule is supplied, a denied (actingPosition, opKind) combination is rejected with PERMISSION_DENIED before ownership is even checked', () => {
  const { board } = makeStore({ canMutate: (actingPositionId, opKind) => !(actingPositionId === 'GC' && opKind === 'DropStrip') });
  const strip = createStrip(board, 'GC');
  const result = board.applyMutation(mutation(strip, { kind: 'DropStrip', reason: 'x' }), 'GC', 'GC');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'PERMISSION_DENIED');
});

test('CreateStrip itself is gated by canMutate (only OPS may originate flight data, guide §4.1 rule 3)', () => {
  const { board } = makeStore({ canMutate: (actingPositionId, opKind) => !(opKind === 'CreateStrip' && actingPositionId !== 'OPS') });
  const result = board.applyMutation(createMutation(), 'GC', 'GC');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'PERMISSION_DENIED');
  assert.equal(board.getAll().length, 0);
});

test('without a canMutate rule supplied, permission checking is simply skipped (opt-in hook, existing callers/tests unaffected)', () => {
  const { board } = makeStore(); // fixture makeRules() defines no canMutate
  const result = board.applyMutation(createMutation(), 'GC', 'GC');
  assert.equal(result.ok, true);
});

// ── CreateStrip role-scoped permission (Phase 2, docs/adr/0008) ─────────

test('CreateStrip is rejected PERMISSION_DENIED when canCreateStripType says no for this (Position, stripType) pair, before touching flightDataStore', () => {
  const { board, flightDataStore } = makeStore({
    canCreateStripType: (actingPositionId, stripType) => actingPositionId === 'OPS' && stripType === 'DEPARTURE',
  });
  const result = board.applyMutation(createMutation({ op: { ...createMutation().op, stripType: 'ARRIVAL' } }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'PERMISSION_DENIED');
  assert.equal(flightDataStore.getAll().length, 0); // no side effect on a denied CreateStrip
});

test('CreateStrip succeeds when canCreateStripType allows this (Position, stripType) pair', () => {
  const { board } = makeStore({
    canCreateStripType: (actingPositionId, stripType) => actingPositionId === 'AP' && stripType === 'ARRIVAL',
  });
  const result = board.applyMutation(createMutation({ op: { ...createMutation().op, stripType: 'ARRIVAL' } }), 'AP', 'AP');
  assert.equal(result.ok, true);
  assert.equal(result.strip.stripType, 'ARRIVAL');
});

test('CreateStrip defaults to role DEPARTURE when op.stripType is omitted', () => {
  const { board } = makeStore({ canCreateStripType: (id, stripType) => id === 'OPS' && stripType === 'DEPARTURE' });
  const result = board.applyMutation(createMutation(), 'OPS', 'OPS'); // no op.stripType at all
  assert.equal(result.ok, true);
  assert.equal(result.strip.stripType, 'DEPARTURE');
});

test('an ARRIVAL CreateStrip defaults its initial state to INBOUND, not PROPOSED', () => {
  const { board } = makeStore({ canCreateStripType: () => true });
  const result = board.applyMutation(createMutation({ op: { ...createMutation().op, stripType: 'ARRIVAL' } }), 'AP', 'AP');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'INBOUND');
});

// Bug found in live testing (docs/adr/0023): the pre-fix default was a raw
// `stripType === 'ARRIVAL' ? 'INBOUND' : 'PROPOSED'` binary, which would have
// silently given a new OVERFLIGHT Strip the invalid state 'PROPOSED' (not
// even in OVERFLIGHT_STATE_SET) since no caller passes op.initialState.
test('an OVERFLIGHT CreateStrip defaults its initial state to INBOUND, not PROPOSED', () => {
  const { board } = makeStore({ canCreateStripType: () => true });
  const result = board.applyMutation(createMutation({ op: { ...createMutation().op, stripType: 'OVERFLIGHT' } }), 'CTR', 'CTR');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'INBOUND');
});

test('CreateStrip with an unknown role is rejected VALIDATION_ERROR when isValidStripType is supplied', () => {
  const { board } = makeStore({ isValidStripType: (stripType) => ['DEPARTURE', 'ARRIVAL'].includes(stripType) });
  const result = board.applyMutation(createMutation({ op: { ...createMutation().op, stripType: 'OVERFLIGHT' } }), 'OPS', 'OPS');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'VALIDATION_ERROR');
});

test('without isValidStripType/canCreateStripType rules supplied, CreateStrip role-gating is simply skipped (opt-in hooks, existing fixtures unaffected)', () => {
  const { board } = makeStore(); // fixture makeRules() defines neither
  const result = board.applyMutation(createMutation(), 'ANY_POSITION', 'ANY_POSITION');
  assert.equal(result.ok, true);
});

// ── DropStrip (guide §3.4) ───────────────────────────────────────────────

test('DropStrip sets state DROPPED and removeIndicator, but the Strip remains queryable via getStrip/getAll', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const result = board.applyMutation(mutation(strip, { kind: 'DropStrip', reason: 'cancelled' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.equal(result.strip.state, 'DROPPED');
  assert.equal(result.strip.flags.removeIndicator, true);
  assert.ok(board.getStrip(strip.stripId)); // still queryable
  assert.equal(board.getAll().some(s => s.stripId === strip.stripId), true);
});

test('a DROPPED Strip leaves the visible Board — getRack excludes it', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'DropStrip', reason: 'cancelled' }), 'OPS', 'OPS');
  assert.equal(board.getRack(strip.bayId, strip.rackId).some(s => s.stripId === strip.stripId), false);
});

test('DropStrip releases the flight data\'s beacon code back to the allocator', () => {
  const { board, flightDataStore } = makeStore();
  const strip = createStrip(board);
  const code = flightDataStore.getFlightData(strip.flightDataId).identity.beaconAssigned;
  board.applyMutation(mutation(strip, { kind: 'DropStrip', reason: 'cancelled' }), 'OPS', 'OPS');
  assert.equal(flightDataStore.codeAllocator.isAllocated(code), false);
});

// ── Mutation log wiring ─────────────────────────────────────────────────────

test('a successful Mutation is recorded to the attached mutation log with actingPositionId/actorId/before/after', () => {
  const recorded = [];
  const { board } = makeStore(undefined, { mutationLog: { record: (entry) => recorded.push(entry) } });

  const strip = createStrip(board, 'OPS', {}); // CreateStrip itself is recorded too
  board.applyMutation(mutation(strip, { kind: 'SetFlag', flag: 'offset', value: true }), 'OPS', 'controller-A');

  assert.equal(recorded.length, 2); // CreateStrip + SetFlag
  const setFlagEntry = recorded[1];
  assert.equal(setFlagEntry.op, 'SetFlag');
  assert.equal(setFlagEntry.actingPositionId, 'OPS');
  assert.equal(setFlagEntry.actorId, 'controller-A');
  assert.equal(setFlagEntry.before.flags.offset, false);
  assert.equal(setFlagEntry.after.flags.offset, true);
});

test('a failed Mutation is NOT recorded to the mutation log', () => {
  const recorded = [];
  const { board } = makeStore(undefined, { mutationLog: { record: (entry) => recorded.push(entry) } });

  const strip = createStrip(board);
  recorded.length = 0; // ignore the CreateStrip entry
  board.applyMutation(mutation(strip, { kind: 'SetFlag', flag: 'bogus', value: true }), 'OPS', 'OPS');
  assert.equal(recorded.length, 0);
});

// ── Restart / persistence (WP4's explicit "test with an actual restart") ──

test('a Strip snapshot/restore round-trip resolves to exactly one owner, unchanged (D7)', () => {
  const { board } = makeStore();
  const strip = createStrip(board, 'OPS');
  board.applyMutation(mutation(strip, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'pending-clearance', rackId: 'main' }), 'OPS', 'OPS');

  const snap = board.snapshot();

  // Simulate an actual restart: a brand-new BoardStore/FlightDataStore instance,
  // as would happen on process restart, restoring only from persisted data.
  const freshFlightDataStore = new FlightDataStore();
  const freshBoard = new BoardStore(freshFlightDataStore, fullRules(makeRules()));
  freshBoard.restore(snap);

  const restored = freshBoard.getStrip(strip.stripId);
  assert.ok(restored);
  assert.equal(restored.ownerPositionId, 'CD');
  assert.equal(freshBoard.getAll().filter(s => s.stripId === strip.stripId).length, 1); // exactly one, never duplicated
});

test('restore() preserves the cid sequence so future CreateStrip calls do not reuse an old cid', () => {
  const { board } = makeStore();
  const first = createStrip(board);
  const snap = board.snapshot();

  const freshFlightDataStore = new FlightDataStore();
  const freshBoard = new BoardStore(freshFlightDataStore, fullRules(makeRules()));
  freshBoard.restore(snap);
  const second = createStrip(freshBoard, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'ZZZ9999' } } });

  assert.notEqual(second.cid, first.cid);
});

// ── docs/adr/0081 (L27): one Board event, every touched Strip ─────────────

function named(board, callsign) {
  return createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign } } });
}

test('a forced exhaustion rebalance puts every re-keyed Strip in drainTouched()', () => {
  const { board } = makeStore();
  const a = named(board, 'AAA1111');
  const b = named(board, 'BBB2222');
  const c = named(board, 'CCC3333');
  const d = named(board, 'DDD4444');
  // "X" and "X0" have no key between them: ORDER_KEY_EXHAUSTED, so a rebalance.
  board.getStrip(a.stripId).orderKey = 'X';
  board.getStrip(b.stripId).orderKey = 'X0';
  board.getStrip(c.stripId).orderKey = 'Y';
  board.drainTouched();
  const before = new Map(board.getAll().map(s => [s.stripId, s.rev]));

  const r = board.applyMutation(mutation(board.getStrip(d.stripId), { kind: 'MoveStrip', bayId: 'proposed', rackId: 'main', afterStripId: a.stripId, beforeStripId: b.stripId }), 'OPS', 'OPS');
  assert.equal(r.ok, true, JSON.stringify(r));
  const touched = board.drainTouched();
  for (const s of board.getAll()) {
    if (s.rev !== before.get(s.stripId)) assert.ok(touched.includes(s.stripId), `${s.stripId} was re-keyed but not reported`);
  }
  assert.deepEqual(new Set(touched), new Set([a.stripId, b.stripId, c.stripId, d.stripId]));
  assert.deepEqual(board.drainTouched(), [], 'a drain forgets what it returned');
});

test('a same-slot insert storm (400 pairs) never produces a key longer than 41', () => {
  const { board } = makeStore();
  const ids = [named(board, 'OKP0').stripId, named(board, 'OKP1').stripId, named(board, 'OKP2').stripId];
  let maxLen = 0;
  for (let p = 0; p < 400; p++) {
    for (const mover of [ids[1], ids[2]]) {
      const rack = board.getRack('proposed', 'main');
      const rest = rack.filter(x => x.stripId !== mover);
      const anchor = rest[0];
      const next = rest[1] || null;
      const r = board.applyMutation(mutation(board.getStrip(mover), { kind: 'MoveStrip', bayId: 'proposed', rackId: 'main', afterStripId: anchor.stripId, beforeStripId: next ? next.stripId : null }), 'OPS', 'OPS');
      assert.equal(r.ok, true, JSON.stringify(r));
      for (const s of board.getAll()) maxLen = Math.max(maxLen, s.orderKey.length);
    }
  }
  assert.ok(maxLen <= 41, `max key length ${maxLen}`);
  const keys = board.getRack('proposed', 'main').map(s => s.orderKey);
  assert.deepEqual(keys, [...keys].sort());
});

test('a refused Mutation leaves drainTouched() empty', () => {
  const { board } = makeStore();
  const s = createStrip(board);
  board.drainTouched();
  const stale = board.applyMutation({ ...mutation(s, { kind: 'SetFlag', flag: 'offset', value: true }), baseRev: s.rev + 7 }, 'OPS', 'OPS');
  assert.equal(stale.ok, false);
  const notOwner = board.applyMutation(mutation(s, { kind: 'SetFlag', flag: 'offset', value: true }), 'GC', 'GC');
  assert.equal(notOwner.ok, false);
  const bad = board.applyMutation(mutation(s, { kind: 'SetFlag', flag: 'nope', value: true }), 'OPS', 'OPS');
  assert.equal(bad.ok, false);
  assert.deepEqual(board.drainTouched(), []);
});

// ── docs/adr/0081 (L27): the replay record ──────────────────────────────────

test('a replayed STALE_REV refusal returns the current Strip, not the one at refusal time', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const staleMut = { ...mutation(strip, { kind: 'SetFlag', flag: 'offset', value: true }), baseRev: strip.rev - 1 };
  const r1 = board.applyMutation(staleMut, 'OPS', 'OPS');
  assert.equal(r1.reason, 'STALE_REV');
  const revAtRefusal = r1.strip.rev;
  // The Board moves on.
  assert.equal(board.applyMutation(mutation(board.getStrip(strip.stripId), { kind: 'SetFlag', flag: 'flipped', value: true }), 'OPS', 'OPS').ok, true);
  const r2 = board.applyMutation(staleMut, 'OPS', 'OPS');
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'STALE_REV');
  assert.equal(r2.strip.rev, revAtRefusal + 1, 'the replica is handed today\'s Strip, never an older one');
});

test('the cache holds no Strip or flight data object', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  board.applyMutation(mutation(strip, { kind: 'SetFlag', flag: 'offset', value: true }), 'OPS', 'OPS');
  board.applyMutation({ ...mutation(strip, { kind: 'SetFlag', flag: 'offset', value: true }), baseRev: 0 }, 'OPS', 'OPS');
  board.applyMutation(mutation(board.getStrip(strip.stripId), { kind: 'SetBlock', blockId: '9E', value: 'x' }), 'OPS', 'OPS');
  assert.ok(board._appliedMutations.size >= 4);
  for (const record of board._appliedMutations.values()) {
    assert.ok(Object.isFrozen(record));
    for (const v of Object.values(record)) {
      assert.ok(v === null || typeof v !== 'object', `a cached value is an object: ${JSON.stringify(v)}`);
    }
    assert.doesNotThrow(() => JSON.stringify(record));
  }
});

test('a Mutation without a clientMutationId is never answered from the cache', () => {
  const { board } = makeStore();
  const strip = createStrip(board);
  const r1 = board.applyMutation({ stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'SetFlag', flag: 'offset', value: true } }, 'OPS', 'OPS');
  const r2 = board.applyMutation({ stripId: strip.stripId, baseRev: board.getStrip(strip.stripId).rev, op: { kind: 'SetFlag', flag: 'flipped', value: true } }, 'OPS', 'OPS');
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r2.replayed, undefined);
  assert.equal(board.getStrip(strip.stripId).flags.flipped, true);
});

// ── observeTouches (SYNC, W5-7): the soak host's touch record, without patching the kernel's `recordTouch` ─────────────────

test('observeTouches sees every touch once, after its ring entry, in order; a wrap of _rebalanceRack attributes the rebalance touches; an archive is not a touch', () => {
  const { board } = makeStore();
  const a = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'AAA1111' } } });
  const b = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'BBB2222' } } });
  const c = createStrip(board, 'OPS', { op: { ...createMutation().op, flightData: { ...createMutation().op.flightData, callsign: 'CCC3333' } } });
  board.getStrip(a.stripId).orderKey = 'V';
  board.getStrip(b.stripId).orderKey = 'V';

  // The host-core shape: a cause stack fed by by-name wraps, and one observer per Board.
  const causeStack = [];
  const seen = [];
  const ringAtCall = [];
  const off = board.observeTouches((id) => {
    seen.push({ id, cause: causeStack.length ? causeStack[causeStack.length - 1] : null });
    ringAtCall.push(board.currentSeq);
  });
  const orig = board._rebalanceRack.bind(board);
  let rebalances = 0;
  board._rebalanceRack = (...args) => { rebalances++; causeStack.push('REBALANCE_SIDE_EFFECT'); try { return orig(...args); } finally { causeStack.pop(); } };

  const seqBefore = board.currentSeq;
  const result = board.applyMutation(mutation(c, { kind: 'MoveStrip', bayId: 'proposed', rackId: 'main', afterStripId: a.stripId, beforeStripId: b.stripId }), 'OPS', 'OPS');
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(rebalances, 1);
  const ring = board._state.log.filter(e => e.seq > seqBefore);
  assert.deepEqual(seen.map(s => s.id), ring.map(e => e.id), 'one observation per ring entry, in order');
  assert.deepEqual(ringAtCall, ring.map(e => e.seq), 'called after its ring entry');
  const rebalanced = seen.filter(s => s.cause === 'REBALANCE_SIDE_EFFECT').map(s => s.id).sort();
  assert.deepEqual(rebalanced, [a.stripId, b.stripId].sort(), 'the Rack minus the moving Strip');
  assert.deepEqual(seen.filter(s => s.cause === null).map(s => s.id), [c.stripId]);

  // Not for a gone entry; and the returned function removes the observer.
  seen.length = 0;
  board.applyMutation(mutation(board.getStrip(c.stripId), { kind: 'DropStrip' }), 'OPS', 'OPS');
  const n = seen.length;
  assert.ok(n >= 1);
  board.archiveStrip(c.stripId, 'AGE');
  assert.equal(seen.length, n, 'an archive adds a gone entry, not a touch');
  off();
  board.applyMutation(mutation(board.getStrip(a.stripId), { kind: 'SetFlag', flag: 'offset', value: true }), 'OPS', 'OPS');
  assert.equal(seen.length, n);
});

test('the double-tap guard reads the injected wall clock and its configured length (docs/adr/0096)', () => {
  const nla = { computeNla: (strip) => (strip.state === 'PROPOSED' ? { toState: 'PENDING_CLEARANCE' } : strip.state === 'PENDING_CLEARANCE' ? { toState: 'CLEARED' } : null) };
  const press = (board, strip) => board.applyMutation({ clientMutationId: crypto.randomUUID(), stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'InvokeNla' } }, 'OPS', 'OPS');
  for (const [guardMs, expectSecond] of [[undefined, 'PENDING_CLEARANCE'], [0, 'CLEARED']]) {
    const wall = { t: 5_000_000, now() { return this.t; } };
    const board = new BoardStore(new FlightDataStore(), fullRules(makeRules(nla)), { wallClock: wall, ...(guardMs === undefined ? {} : { nlaGuard: { ms: guardMs } }) });
    const strip = board.applyMutation(createMutation(), 'OPS', 'OPS').strip;
    press(board, strip);
    wall.t += 399; // the wall clock stands still: no real time passes in this test
    assert.equal(press(board, board.getStrip(strip.stripId)).strip.state, expectSecond, `guard ${guardMs ?? 'default'} ms, 399 ms later`);
  }
});

test('CRCSYNC_NLA_GUARD_MS is honoured only with CRCSYNC_TEST_RESET=1', async () => {
  const { nlaGuardFromEnv } = await import('../src/app.js');
  assert.equal(nlaGuardFromEnv({ CRCSYNC_NLA_GUARD_MS: '0' }), undefined);
  assert.equal(nlaGuardFromEnv({ CRCSYNC_TEST_RESET: '1' }), undefined);
  assert.equal(nlaGuardFromEnv({ CRCSYNC_TEST_RESET: '1', CRCSYNC_NLA_GUARD_MS: '0' }), 0);
  assert.throws(() => nlaGuardFromEnv({ CRCSYNC_TEST_RESET: '1', CRCSYNC_NLA_GUARD_MS: 'x' }), /CRCSYNC_NLA_GUARD_MS/);
});

test("SetBlock 9A-TAXI (GC's taxi route) is a Strip annotation, not flight data: a new value supersedes the old", () => {
  const { board, flightDataStore } = makeStore();
  const strip = createStrip(board);
  const fdBefore = JSON.stringify(flightDataStore.getFlightData(strip.flightDataId));
  assert.equal(board.applyMutation(mutation(strip, { kind: 'SetBlock', blockId: '9A-TAXI', value: 'A B1 HS 23' }), 'OPS', 'OPS').ok, true);
  const result = board.applyMutation(mutation(board.getStrip(strip.stripId), { kind: 'SetBlock', blockId: '9A-TAXI', value: 'A B2 HS 23' }), 'OPS', 'OPS');
  assert.equal(result.ok, true);
  assert.deepEqual(result.strip.annotations['9A-TAXI'].entries.map(e => [e.value, e.status]),
    [['A B1 HS 23', 'SUPERSEDED'], ['A B2 HS 23', 'ACTIVE']]);
  assert.equal(JSON.stringify(flightDataStore.getFlightData(strip.flightDataId)), fdBefore, 'the flight data is untouched');
});
