import { test } from 'node:test';
import assert from 'node:assert/strict';

const { STATES, ARRIVAL_STATES, isValidState, isFlightPlanValid, isVoidExpired, computeNla: rawComputeNla, missingForClearance } =
  await import('../src/efsp/nla.js');
const { shippedNlaCtx } = await import('./helpers/nla-ctx.mjs');

// The receiving Position comes from the facility files (docs/adr/0172 §3): a hand-built staffing ctx gets the shipped
// receivers of its Facility (Incirlik unless it names one) for the Position that works the Strip's state there.
const OWNER = { PROPOSED: 'OPS', CLEARED: 'CD', HELD: 'CD', TAXI: 'GC', DEPARTED: 'LC', INBOUND: 'AP', LANDED: 'LC' };
const OWNER_AT = { CENTER: { INBOUND: 'CTR' } };
function computeNla(strip, flightData, now, ctx) {
  if (!ctx) return rawComputeNla(strip, flightData, now, ctx);
  const facilityId = ctx.facilityId || 'INCIRLIK';
  const owner = (OWNER_AT[facilityId] || {})[strip.state] || OWNER[strip.state] || 'OPS';
  return rawComputeNla(strip, flightData, now, shippedNlaCtx(facilityId, owner, ctx));
}

// Mission-clock ms (docs/adr/0079) — the gates take `now` explicitly, never the wall clock.
const NOW = Date.UTC(2016, 5, 21, 2, 40);

function makeFlightData(overrides = {}) {
  return {
    identity: { beaconAssigned: '1234', ...overrides.identity },
    filed: { route: 'DCT', requestedAltitude: '250', departureAirport: 'LTAG', destinationAirport: 'LTAC', ...overrides.filed },
    assigned: { departureRelease: 'RELEASED', releaseTimeUtc: null, voidTimeUtc: null, voidDeadlineUtc: null, ...overrides.assigned },
  };
}

function makeStrip(state) { return { state }; }

test('every declared State has exactly one NLA or a rendered inhibit reason — never undefined/unhandled', () => {
  for (const state of STATES) {
    const result = computeNla(makeStrip(state), makeFlightData(), NOW);
    if (state === 'DROPPED') {
      assert.equal(result, null); // terminal — no NLA at all, and that's the one deliberate exception
    } else {
      assert.ok(result !== undefined, state);
      assert.ok(result === null || 'toState' in result || 'inhibited' in result, state);
    }
  }
});

test('isValidState accepts every declared DEPARTURE state (default stripType) and rejects everything else', () => {
  for (const s of STATES) assert.equal(isValidState(s), true, s);
  assert.equal(isValidState('NOT_A_STATE'), false);
  assert.equal(isValidState(''), false);
  assert.equal(isValidState(undefined), false);
});

test('isValidState is role-aware: an ARRIVAL state is invalid under the default (DEPARTURE) stripType, and vice versa', () => {
  assert.equal(isValidState('INBOUND'), false); // valid ARRIVAL state, but no role given -> DEPARTURE default
  assert.equal(isValidState('INBOUND', 'ARRIVAL'), true);
  assert.equal(isValidState('PROPOSED', 'ARRIVAL'), false); // valid DEPARTURE state, invalid for ARRIVAL
});

test('DROPPED — the one state name both lifecycles share — is valid under either role', () => {
  assert.equal(isValidState('DROPPED', 'DEPARTURE'), true);
  assert.equal(isValidState('DROPPED', 'ARRIVAL'), true);
});

test('isValidState returns false for an unknown role entirely, never a throw', () => {
  assert.equal(isValidState('PROPOSED', 'OVERFLIGHT'), false);
});

// ── PROPOSED -> PENDING_CLEARANCE ───────────────────────────────────────────

test('PROPOSED is inhibited until a beacon code is assigned (guide §3.5)', () => {
  const result = computeNla(makeStrip('PROPOSED'), makeFlightData({ identity: { beaconAssigned: null } }), NOW);
  assert.deepEqual(result, { inhibited: 'no beacon code assigned' });
});

test('PROPOSED with a beacon assigned but CD neither staffed nor consolidated at another Position is inhibited — no receiving Position present', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: () => null };
  const result = computeNla(makeStrip('PROPOSED'), makeFlightData(), Date.now(), ctx);
  assert.deepEqual(result, { inhibited: 'no receiving Position present' });
});

test('PROPOSED with a beacon assigned advances to PENDING_CLEARANCE, transferring to CD, once CD is staffed', () => {
  const ctx = { isStaffed: (id) => id === 'CD', consolidatedAt: () => null };
  const result = computeNla(makeStrip('PROPOSED'), makeFlightData(), Date.now(), ctx);
  assert.deepEqual(result, { toState: 'PENDING_CLEARANCE', transferTo: 'CD' });
});

test('PROPOSED transitions when CD is unstaffed but consolidated at another Position', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: (id) => (id === 'CD' ? 'OPS' : null) };
  const result = computeNla(makeStrip('PROPOSED'), makeFlightData(), Date.now(), ctx);
  assert.deepEqual(result, { toState: 'PENDING_CLEARANCE', transferTo: 'CD' });
});

test('PROPOSED with a null flightData (defensive) is inhibited on the beacon check, before staffing is even considered', () => {
  const result = computeNla(makeStrip('PROPOSED'), null, NOW);
  assert.deepEqual(result, { inhibited: 'no beacon code assigned' });
});

// ── PENDING_CLEARANCE -> CLEARED ─────────────────────────────────────────

// The reason NAMES the Blocks now (F-104) — it used to be the bare string
// 'flight plan invalid', which left a controller to guess among 28 chips.
test('PENDING_CLEARANCE is inhibited when required filed fields are missing, naming the Block', () => {
  const labelFor = { requestedAltitude: 'ALT', departureAirport: 'DEP', destinationAirport: 'DEST', route: 'RTE' };
  for (const [missing, label] of Object.entries(labelFor)) {
    const flightData = makeFlightData({ filed: { [missing]: '' } });
    const result = computeNla(makeStrip('PENDING_CLEARANCE'), flightData, NOW);
    assert.deepEqual(result, { inhibited: `flight plan incomplete \u2014 ${label} not filed` }, missing);
  }
});

test('an empty flight plan names all four Blocks, in Block order', () => {
  const flightData = makeFlightData({ filed: { route: '', requestedAltitude: '', departureAirport: '', destinationAirport: '' } });
  assert.deepEqual(
    computeNla(makeStrip('PENDING_CLEARANCE'), flightData, NOW),
    { inhibited: 'flight plan incomplete \u2014 ALT, DEP, DEST, RTE not filed' },
  );
});

test('missingForClearance treats a missing flight data as nothing filed at all', () => {
  assert.deepEqual(missingForClearance(null), ['ALT', 'DEP', 'DEST', 'RTE']);
  assert.deepEqual(missingForClearance(makeFlightData()), []);
});

test('PENDING_CLEARANCE with a complete flight plan advances to CLEARED', () => {
  const result = computeNla(makeStrip('PENDING_CLEARANCE'), makeFlightData(), NOW);
  assert.deepEqual(result, { toState: 'CLEARED' });
});

test('isFlightPlanValid is false for a null flightData', () => {
  assert.equal(isFlightPlanValid(null), false);
});

// ── CLEARED -> PUSHBACK ─────────────────────────────────────────────────

test('CLEARED is inhibited when a hold is in force (departureRelease !== RELEASED)', () => {
  for (const state of ['HOLD_FOR_RELEASE', 'RELEASE_TIME', 'CLEARANCE_VOID_TIME']) {
    const flightData = makeFlightData({ assigned: { departureRelease: state } });
    const result = computeNla(makeStrip('CLEARED'), flightData, NOW);
    assert.deepEqual(result, { inhibited: 'a hold is in force' }, state);
  }
});

test('CLEARED with departureRelease RELEASED but GC neither staffed nor consolidated at another Position is inhibited', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: () => null };
  const result = computeNla(makeStrip('CLEARED'), makeFlightData(), Date.now(), ctx);
  assert.deepEqual(result, { inhibited: 'no receiving Position present' });
});

test('CLEARED with departureRelease RELEASED advances to PUSHBACK, transferring to GC, once GC is staffed', () => {
  const ctx = { isStaffed: (id) => id === 'GC', consolidatedAt: () => null };
  const result = computeNla(makeStrip('CLEARED'), makeFlightData(), Date.now(), ctx);
  assert.deepEqual(result, { toState: 'PUSHBACK', transferTo: 'GC' });
});

// ── HELD -> PUSHBACK (Release) ───────────────────────────────────────────

test('HELD is inhibited when the release time has not yet been reached', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const flightData = makeFlightData({ assigned: { departureRelease: 'RELEASE_TIME', releaseTimeUtc: now + 60000 } });
  const result = computeNla(makeStrip('HELD'), flightData, now);
  assert.deepEqual(result, { inhibited: 'release time not reached' });
});

test('HELD releases once the release time has passed, transferring to GC, once GC is staffed', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const flightData = makeFlightData({ assigned: { departureRelease: 'RELEASE_TIME', releaseTimeUtc: now - 1000 } });
  const ctx = { isStaffed: (id) => id === 'GC', consolidatedAt: () => null };
  const result = computeNla(makeStrip('HELD'), flightData, now, ctx);
  assert.deepEqual(result, { toState: 'PUSHBACK', transferTo: 'GC' });
});

test('HELD is inhibited once the derived void deadline has expired', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const flightData = makeFlightData({ assigned: { departureRelease: 'CLEARANCE_VOID_TIME', voidDeadlineUtc: now - 1 } });
  const result = computeNla(makeStrip('HELD'), flightData, now);
  assert.deepEqual(result, { inhibited: 'void time expired' });
});

test('HELD with no active hold condition but GC neither staffed nor consolidated at another Position is inhibited', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: () => null };
  const result = computeNla(makeStrip('HELD'), makeFlightData(), Date.now(), ctx);
  assert.deepEqual(result, { inhibited: 'no receiving Position present' });
});

test('HELD with no active hold condition releases to PUSHBACK, transferring to GC — a no-op reassignment if GC already held it', () => {
  const ctx = { isStaffed: (id) => id === 'GC', consolidatedAt: () => null };
  const result = computeNla(makeStrip('HELD'), makeFlightData(), Date.now(), ctx);
  assert.deepEqual(result, { toState: 'PUSHBACK', transferTo: 'GC' });
});

// ── WP4A (docs/adr/0017), §4.6.2: HOLD_FOR_RELEASE + standing releases ───

test('HELD with departureRelease HOLD_FOR_RELEASE and no matching standing release is inhibited, pointing at OPERATIONAL_REQUEST', () => {
  const flightData = makeFlightData({ assigned: { departureRelease: 'HOLD_FOR_RELEASE' } });
  const ctx = { isStaffed: (id) => id === 'GC', consolidatedAt: () => null, standingReleases: [] };
  const result = computeNla(makeStrip('HELD'), flightData, Date.now(), ctx);
  assert.deepEqual(result, { inhibited: 'outside standing release envelope — file OPERATIONAL_REQUEST' });
});

test('HELD with departureRelease HOLD_FOR_RELEASE and a matching standing release proceeds normally (skips straight to the GC-staffing check)', () => {
  const flightData = makeFlightData({ assigned: { departureRelease: 'HOLD_FOR_RELEASE' }, filed: { route: 'DCT', requestedAltitude: '250', departureAirport: 'LTAG', destinationAirport: 'LTAC' } });
  const ctx = {
    isStaffed: (id) => id === 'GC', consolidatedAt: () => null,
    standingReleases: [{ envelopeId: 'e1', stereoRoute: 'DCT', active: true }],
  };
  const result = computeNla(makeStrip('HELD'), flightData, Date.now(), ctx);
  assert.deepEqual(result, { toState: 'PUSHBACK', transferTo: 'GC' });
});

test('every pre-WP4A caller (ctx.standingReleases omitted) defaults to an empty envelope list — HOLD_FOR_RELEASE is inhibited by default, never a throw', () => {
  const flightData = makeFlightData({ assigned: { departureRelease: 'HOLD_FOR_RELEASE' } });
  const result = computeNla(makeStrip('HELD'), flightData, Date.now(), { isStaffed: () => true, consolidatedAt: () => null });
  assert.deepEqual(result, { inhibited: 'outside standing release envelope — file OPERATIONAL_REQUEST' });
});

test('RELEASE_TIME and CLEARANCE_VOID_TIME are unaffected by the standing-release check — only HOLD_FOR_RELEASE triggers it', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const flightData = makeFlightData({ assigned: { departureRelease: 'RELEASE_TIME', releaseTimeUtc: now - 1000 } });
  const ctx = { isStaffed: (id) => id === 'GC', consolidatedAt: () => null, standingReleases: [] };
  const result = computeNla(makeStrip('HELD'), flightData, now, ctx);
  assert.deepEqual(result, { toState: 'PUSHBACK', transferTo: 'GC' }); // not the standing-release inhibit
});

// ── isVoidExpired ────────────────────────────────────────────────────────

test('isVoidExpired is true at exactly the deadline and after, false before', () => {
  const deadline = Date.UTC(2026, 0, 1, 12, 30, 0);
  assert.equal(isVoidExpired(makeFlightData({ assigned: { voidDeadlineUtc: deadline } }), deadline), true);
  assert.equal(isVoidExpired(makeFlightData({ assigned: { voidDeadlineUtc: deadline } }), deadline + 1), true);
  assert.equal(isVoidExpired(makeFlightData({ assigned: { voidDeadlineUtc: deadline } }), deadline - 1), false);
});

test('isVoidExpired is false when no voidDeadlineUtc is set', () => {
  assert.equal(isVoidExpired(makeFlightData(), NOW), false);
});

// ── The rest of the straight-line lifecycle ─────────────────────────────

test('PUSHBACK -> TAXI, state-only (still GC\'s own — no boundary crossed)', () => {
  assert.deepEqual(computeNla(makeStrip('PUSHBACK'), makeFlightData(), NOW), { toState: 'TAXI' });
});

test('TAXI is inhibited when LC is neither staffed nor consolidated at another Position', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeStrip('TAXI'), makeFlightData(), Date.now(), ctx), { inhibited: 'no receiving Position present' });
});

test('TAXI transitions to RUNWAY_QUEUE, transferring to LC, once LC is staffed', () => {
  const ctx = { isStaffed: (id) => id === 'LC', consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeStrip('TAXI'), makeFlightData(), Date.now(), ctx), { toState: 'RUNWAY_QUEUE', transferTo: 'LC' });
});

test('RUNWAY_QUEUE -> LUAW -> DEPARTED, state-only, unconditionally in Phase 2 (WP6 inhibits not yet built; both stay LC\'s own)', () => {
  assert.deepEqual(computeNla(makeStrip('RUNWAY_QUEUE'), makeFlightData(), NOW), { toState: 'LUAW' });
  assert.deepEqual(computeNla(makeStrip('LUAW'), makeFlightData(), NOW), { toState: 'DEPARTED' });
});

// Phase 2 (docs/adr/0007, superseding ADR 0005's always-succeed stub) —
// DEPARTED's NLA is now a real, staffing-gated "Hand Off" to AP.

test('DEPARTED is inhibited when AP is neither staffed nor consolidated at another Position — no receiving Position present', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeStrip('DEPARTED'), makeFlightData(), Date.now(), ctx), { inhibited: 'no receiving Position present' });
});

test('DEPARTED transitions to HANDED_OFF, transferring to AP, once AP is staffed', () => {
  const ctx = { isStaffed: (id) => id === 'AP', consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeStrip('DEPARTED'), makeFlightData(), Date.now(), ctx), { toState: 'HANDED_OFF', transferTo: 'AP' });
});

test('DEPARTED transitions when AP is unstaffed but consolidated at another Position', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: (id) => (id === 'AP' ? 'LC' : null) };
  assert.deepEqual(computeNla(makeStrip('DEPARTED'), makeFlightData(), Date.now(), ctx), { toState: 'HANDED_OFF', transferTo: 'AP' });
});

test('DEPARTED with no ctx supplied at all defaults to inhibited, not a throw — a safe degrade, not a crash', () => {
  assert.deepEqual(computeNla(makeStrip('DEPARTED'), makeFlightData(), NOW), { inhibited: 'no receiving Position present' });
});

test('HANDED_OFF advances to DROPPED', () => {
  assert.deepEqual(computeNla(makeStrip('HANDED_OFF'), makeFlightData(), NOW), { toState: 'DROPPED' });
});

test('DROPPED has no NLA — a terminal state', () => {
  assert.equal(computeNla(makeStrip('DROPPED'), makeFlightData(), NOW), null);
});

// ── ARRIVAL lifecycle (Phase 2, docs/adr/0008 — [SOURCE-DEFINED]) ────────
// INBOUND -> HANDED_TO_TOWER -> FINAL -> LANDED -> TAXI_IN -> DROPPED

function makeArrivalStrip(state) { return { state, stripType: 'ARRIVAL' }; }

test('every declared ARRIVAL State has exactly one NLA or a rendered inhibit reason — never undefined/unhandled', () => {
  for (const state of ARRIVAL_STATES) {
    const result = computeNla(makeArrivalStrip(state), makeFlightData(), NOW);
    if (state === 'DROPPED') {
      assert.equal(result, null);
    } else {
      assert.ok(result !== undefined, state);
      assert.ok(result === null || 'toState' in result || 'inhibited' in result, state);
    }
  }
});

test('INBOUND is inhibited when LC is neither staffed nor consolidated at another Position', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeArrivalStrip('INBOUND'), makeFlightData(), Date.now(), ctx), { inhibited: 'no receiving Position present' });
});

test('INBOUND transitions to HANDED_TO_TOWER, transferring to LC, once LC is staffed', () => {
  const ctx = { isStaffed: (id) => id === 'LC', consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeArrivalStrip('INBOUND'), makeFlightData(), Date.now(), ctx), { toState: 'HANDED_TO_TOWER', transferTo: 'LC' });
});

test('INBOUND transitions when LC is unstaffed but consolidated at another Position', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: (id) => (id === 'LC' ? 'AP' : null) };
  assert.deepEqual(computeNla(makeArrivalStrip('INBOUND'), makeFlightData(), Date.now(), ctx), { toState: 'HANDED_TO_TOWER', transferTo: 'LC' });
});

// ── WP4A (docs/adr/0014): a CENTER-held INBOUND Strip's next step is the
// cross-Facility HANDOFF, not an intrafacility LC transfer ────────────

test('INBOUND is inhibited with a HANDOFF-pointing reason when ctx.facilityId is CENTER, even if LC would otherwise be staffed — there is no LC at CENTER to transfer to at all', () => {
  const ctx = { isStaffed: () => true, consolidatedAt: () => null, facilityId: 'CENTER' };
  assert.deepEqual(
    computeNla(makeArrivalStrip('INBOUND'), makeFlightData(), Date.now(), ctx),
    { inhibited: 'cross-Facility HANDOFF required — use Coordinate' },
  );
});

test('a ctx that names no receivers knows of no LC: INBOUND is the cross-Facility HANDOFF (nla.js _normalizeCtx default), never a guessed LC', () => {
  const ctx = { isStaffed: (id) => id === 'LC', consolidatedAt: () => null };
  assert.equal('receiverFor' in ctx, false);
  assert.deepEqual(rawComputeNla(makeArrivalStrip('INBOUND'), makeFlightData(), Date.now(), ctx), { inhibited: 'cross-Facility HANDOFF required — use Coordinate' });
});

test('a HELD departure a GC already holds stays with that GC at PUSHBACK, no receiver asked (the kept case)', () => {
  let asked = 0;
  const ctx = { isStaffed: (id) => id === 'GC', consolidatedAt: () => null, ownerPositionId: 'GC', ownerRole: 'GC', receiverFor: () => { asked++; return null; } };
  assert.deepEqual(rawComputeNla(makeStrip('HELD'), makeFlightData(), Date.now(), ctx), { toState: 'PUSHBACK', transferTo: 'GC' });
  assert.equal(asked, 0);
});

test('HANDED_TO_TOWER -> FINAL -> LANDED, unconditionally (no WP6/WP7A machinery gates these in Phase 2)', () => {
  // docs/adr/0126: with no pattern cell set the NLA is the straight-in and the full stop; the pattern is legal by drag.
  assert.deepEqual(computeNla(makeArrivalStrip('HANDED_TO_TOWER'), makeFlightData(), NOW), { toState: 'FINAL', alsoLegal: ['TRAFFIC_PATTERN'] });
  assert.deepEqual(computeNla(makeArrivalStrip('FINAL'), makeFlightData(), NOW), { toState: 'LANDED', alsoLegal: ['TRAFFIC_PATTERN'] });
});

test('LANDED is inhibited when GC is neither staffed nor consolidated at another Position', () => {
  const ctx = { isStaffed: () => false, consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeArrivalStrip('LANDED'), makeFlightData(), Date.now(), ctx), { inhibited: 'no receiving Position present' });
});

test('LANDED transitions to TAXI_IN, transferring to GC, once GC is staffed', () => {
  const ctx = { isStaffed: (id) => id === 'GC', consolidatedAt: () => null };
  assert.deepEqual(computeNla(makeArrivalStrip('LANDED'), makeFlightData(), Date.now(), ctx), { toState: 'TAXI_IN', transferTo: 'GC' });
});

test('TAXI_IN advances to DROPPED, matching DEPARTURE\'s own HANDED_OFF -> DROPPED precedent', () => {
  assert.deepEqual(computeNla(makeArrivalStrip('TAXI_IN'), makeFlightData(), NOW), { toState: 'DROPPED' });
});

test('ARRIVAL\'s DROPPED has no NLA — a terminal state, same as DEPARTURE\'s', () => {
  assert.equal(computeNla(makeArrivalStrip('DROPPED'), makeFlightData(), NOW), null);
});

test('a Strip with no role at all (or stripType:DEPARTURE) is unaffected by ARRIVAL\'s table — dispatch is per-Strip, not global state', () => {
  assert.deepEqual(computeNla(makeStrip('PUSHBACK'), makeFlightData(), NOW), { toState: 'TAXI' });
});

// ── OVERFLIGHT lifecycle (docs/adr/0023 — [SOURCE-DEFINED]) ──────────────
// INBOUND -> IN_SECTOR -> HANDED_OFF -> DROPPED — the guide's own four states
// (docs/adr/0087, superseding 0023's TRANSITING -> DROPPED).

function makeOverflightStrip(state) { return { state, stripType: 'OVERFLIGHT' }; }

test('every declared OVERFLIGHT State has exactly one NLA or a rendered inhibit reason — never undefined/unhandled', async () => {
  const { OVERFLIGHT_STATES } = await import('../src/efsp/nla.js');
  for (const state of OVERFLIGHT_STATES) {
    const result = computeNla(makeOverflightStrip(state), makeFlightData(), NOW);
    if (state === 'DROPPED') {
      assert.equal(result, null);
    } else {
      assert.ok(result !== undefined, state);
      assert.ok(result === null || 'toState' in result || 'inhibited' in result, state);
    }
  }
});

test('an OVERFLIGHT walks INBOUND -> IN_SECTOR -> HANDED_OFF -> DROPPED, unconditionally — no staffing gating, no transferTo', () => {
  assert.deepEqual(computeNla(makeOverflightStrip('INBOUND'), makeFlightData(), NOW), { toState: 'IN_SECTOR' });
  assert.deepEqual(computeNla(makeOverflightStrip('IN_SECTOR'), makeFlightData(), NOW), { toState: 'HANDED_OFF' });
  assert.deepEqual(computeNla(makeOverflightStrip('HANDED_OFF'), makeFlightData(), NOW), { toState: 'DROPPED' });
});

test('no OVERFLIGHT state is TRANSITING, and the list is the guide\'s four', async () => {
  const { OVERFLIGHT_STATES } = await import('../src/efsp/nla.js');
  assert.deepEqual(OVERFLIGHT_STATES, ['INBOUND', 'IN_SECTOR', 'HANDED_OFF', 'DROPPED']);
  assert.ok(!OVERFLIGHT_STATES.includes('TRANSITING'));
});

test('OVERFLIGHT\'s DROPPED has no NLA — a terminal state, same as every other role\'s', () => {
  assert.equal(computeNla(makeOverflightStrip('DROPPED'), makeFlightData(), NOW), null);
});

// ── MISSION lifecycle (WP4A second slice) ────────────────────────────────
// TASKED -> AIRBORNE -> ON_STATION -> OFF_STATION -> RTB -> DROPPED — the
// guide's own published lifecycle (§9.8, §3.4's lifecycle list), not invented. No
// staffing gating, no transferTo, same shape as OVERFLIGHT's own table:
// whichever Position originated (or received via TOFI ENTRY) the mission
// works its entire lifecycle solo.

function makeMissionStrip(state) { return { state, stripType: 'MISSION' }; }

test('every declared MISSION State has exactly one NLA or a rendered inhibit reason — never undefined/unhandled', async () => {
  const { MISSION_STATES } = await import('../src/efsp/nla.js');
  for (const state of MISSION_STATES) {
    const result = computeNla(makeMissionStrip(state), makeFlightData(), NOW);
    if (state === 'DROPPED') {
      assert.equal(result, null);
    } else {
      assert.ok(result !== undefined, state);
      assert.ok(result === null || 'toState' in result || 'inhibited' in result, state);
    }
  }
});

test('MISSION advances linearly through its whole lifecycle, unconditionally — no staffing gating', () => {
  assert.deepEqual(computeNla(makeMissionStrip('TASKED'), makeFlightData(), NOW), { toState: 'AIRBORNE' });
  assert.deepEqual(computeNla(makeMissionStrip('AIRBORNE'), makeFlightData(), NOW), { toState: 'ON_STATION' });
  assert.deepEqual(computeNla(makeMissionStrip('ON_STATION'), makeFlightData(), NOW), { toState: 'OFF_STATION' });
  assert.deepEqual(computeNla(makeMissionStrip('OFF_STATION'), makeFlightData(), NOW), { toState: 'RTB' });
  assert.deepEqual(computeNla(makeMissionStrip('RTB'), makeFlightData(), NOW), { toState: 'DROPPED' });
});

test('MISSION\'s DROPPED has no NLA — a terminal state, same as every other role\'s', () => {
  assert.equal(computeNla(makeMissionStrip('DROPPED'), makeFlightData(), NOW), null);
});

// ── §9.10 stereo routes meet the standing release (docs/adr/0050) ────────

test('HELD + HOLD_FOR_RELEASE clears when the flight was FILED on the envelope\'s stereo route', () => {
  // The interaction the whole slice turns on: the agreement is for a named
  // route, and this is the flight that named it.
  const flightData = makeFlightData({
    assigned: { departureRelease: 'HOLD_FOR_RELEASE' },
    filed: { stereoRouteName: 'PACK 1', route: 'LTAG DCT ALPHA DCT LTAG' },
  });
  const ctx = {
    isStaffed: (id) => id === 'GC', consolidatedAt: () => null,
    standingReleases: [{ envelopeId: 'e1', stereoRoute: 'PACK 1', active: true }],
  };
  assert.deepEqual(computeNla(makeStrip('HELD'), flightData, Date.now(), ctx), { toState: 'PUSHBACK', transferTo: 'GC' });
});

test('an envelope naming the EXPANDED route does not release a flight filed under a stereo name', () => {
  const flightData = makeFlightData({
    assigned: { departureRelease: 'HOLD_FOR_RELEASE' },
    filed: { stereoRouteName: 'PACK 1', route: 'LTAG DCT ALPHA DCT LTAG' },
  });
  const ctx = {
    isStaffed: (id) => id === 'GC', consolidatedAt: () => null,
    standingReleases: [{ envelopeId: 'e1', stereoRoute: 'LTAG DCT ALPHA DCT LTAG', active: true }],
  };
  assert.deepEqual(computeNla(makeStrip('HELD'), flightData, Date.now(), ctx),
    { inhibited: 'outside standing release envelope — file OPERATIONAL_REQUEST' });
});

test('amending a stereo flight\'s route puts it back outside the envelope — the label cleared with the route', () => {
  // flight-data-store.js's setField clears filed.stereoRouteName on a route
  // amendment; this is what that clearing is FOR. Modelled here as the
  // post-amendment flight data the store would have produced.
  const amended = makeFlightData({
    assigned: { departureRelease: 'HOLD_FOR_RELEASE' },
    filed: { stereoRouteName: '', route: 'LTAG DCT DELTA' },
  });
  const ctx = {
    isStaffed: (id) => id === 'GC', consolidatedAt: () => null,
    standingReleases: [{ envelopeId: 'e1', stereoRoute: 'PACK 1', active: true }],
  };
  assert.deepEqual(computeNla(makeStrip('HELD'), amended, Date.now(), ctx),
    { inhibited: 'outside standing release envelope — file OPERATIONAL_REQUEST' });
});

test('computeNla and isVoidExpired refuse to guess the time — `now` is the caller\'s mission clock (docs/adr/0079)', () => {
  assert.throws(() => computeNla(makeStrip('HELD'), makeFlightData()), TypeError);
  assert.throws(() => isVoidExpired(makeFlightData()), TypeError);
});
