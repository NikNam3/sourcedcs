import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { airspaceFile } from './helpers/airspace-file.mjs';

// Departure and release sorties — the ways a flight can be stopped on the
// ground, and what it takes to let it go.

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-release-scn-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
  CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
})) process.env[k] = path.join(tmpDir, v);
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

const { createEfsp } = await import('../src/efsp/index.js');
const facilityConfig = (await import('../src/efsp/facility-config.js')).createFacilityConfig();
const { crew, act, mustAct, jumpTo, advance, lapseNlaGuard, DEPARTURE_FLIGHT_DATA, obligationAlerts } = await import('./helpers/efsp-scenario.mjs');

const ATC = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK' };
const MINUTE = 60 * 1000;

/** A cleared flight sitting at CD, which is where every release case begins. */
async function cleared(efsp, c, callsign) {
  let strip = mustAct(efsp, c.OPS, 'OPS', null, {
    kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { ...DEPARTURE_FLIGHT_DATA, callsign },
  });
  strip = await advance(efsp, c.OPS, 'OPS', strip); // -> PENDING_CLEARANCE at CD
  return jumpTo(efsp, c.CD, 'CD', strip, 'CLEARED');
}

/** The cleared flight walked to LC and lined up (LUAW): a hold for release blocks none of it (docs/adr/0174 §3.6). */
async function linedUp(efsp, c, callsign) {
  let strip = await cleared(efsp, c, callsign);
  strip = await advance(efsp, c.CD, 'CD', strip);   // -> READY at GC
  strip = await advance(efsp, c.GC, 'GC', strip);   // -> TAXI
  strip = await advance(efsp, c.GC, 'GC', strip);   // -> RUNWAY_QUEUE at LC
  return advance(efsp, c.LC, 'LC', strip);          // -> LUAW
}
const answer = (efsp, strip, args) => assert.equal(efsp.flightDataStore.setDepartureRelease(strip.flightDataId,
  { answeredBy: { facilityId: 'INCIRLIK', positionId: 'AP' }, ...args }, { by: 'c-ap' }).ok, true);
const fresh = (efsp, strip) => efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId);

// ── 1. held for release ──────────────────────────────────────────────────

test('SCENARIO a flight held for release pushes, taxis and lines up, and waits for the release at the takeoff clearance', async () => {
  const efsp = createEfsp();
  const c = crew(efsp, ATC);
  let strip = await cleared(efsp, c, 'HOLD1');
  answer(efsp, strip, { departureRelease: 'HOLD_FOR_RELEASE', expectDelayMin: 10 });
  strip = await advance(efsp, c.CD, 'CD', strip);
  assert.equal(strip.state, 'READY', 'the hold is no gate hold (JO 7110.65 para 4-3-4 b)');
  strip = await advance(efsp, c.GC, 'GC', strip);
  strip = await advance(efsp, c.GC, 'GC', strip);
  strip = await advance(efsp, c.LC, 'LC', strip);
  assert.equal(strip.state, 'LUAW');

  await lapseNlaGuard(efsp.wallClock);
  const blocked = act(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'InvokeNla' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'RELEASE_REQUIRED');
  assert.equal(blocked.detail, 'held for release by AP, expect 10 min');

  answer(efsp, strip, { departureRelease: 'RELEASED' });
  assert.equal((await advance(efsp, c.LC, 'LC', fresh(efsp, strip))).state, 'DEPARTED');
});

test('SCENARIO cleared for takeoff from the runway queue, beside LUAW, under the same release', async () => {
  const efsp = createEfsp();
  const c = crew(efsp, ATC);
  let strip = await cleared(efsp, c, 'CTO1');
  strip = await advance(efsp, c.CD, 'CD', strip);
  strip = await advance(efsp, c.GC, 'GC', strip);
  strip = await advance(efsp, c.GC, 'GC', strip);
  assert.equal(strip.state, 'RUNWAY_QUEUE');
  assert.deepEqual(strip.nla.also, [{ toState: 'DEPARTED' }]);
  answer(efsp, strip, { departureRelease: 'HOLD_FOR_RELEASE' });
  await lapseNlaGuard(efsp.wallClock);
  assert.equal(act(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'InvokeNla', toState: 'DEPARTED' }).reason, 'RELEASE_REQUIRED');
  assert.equal(act(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'SetState', toState: 'DEPARTED' }).reason, 'RELEASE_REQUIRED');
  answer(efsp, strip, { departureRelease: 'RELEASED' });
  const off = mustAct(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'InvokeNla', toState: 'DEPARTED' });
  assert.equal(off.state, 'DEPARTED');
});

// ── 2. void time ─────────────────────────────────────────────────────────

test('SCENARIO a release goes void while the flight is still on the ground', async () => {
  const efsp = createEfsp();
  const c = crew(efsp, ATC);
  const strip = await linedUp(efsp, c, 'VOID1');

  // A void time already 31 minutes old: the derived deadline (para 4-3-4 h, 30 min after the void time) has passed
  // with the flight still on the runway.
  const voidTime = Date.now() - 31 * MINUTE;
  answer(efsp, strip, { departureRelease: 'RELEASED', voidTimeUtc: voidTime });
  const flightData = efsp.flightDataStore.getFlightData(strip.flightDataId);
  assert.equal(flightData.assigned.voidDeadlineUtc, voidTime + 30 * MINUTE, 'the deadline is derived, not entered');

  await lapseNlaGuard(efsp.wallClock);
  const blocked = act(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'InvokeNla' });
  assert.equal(blocked.reason, 'RELEASE_VOID');
  assert.equal(blocked.detail, 'release void, request a new one');

  const alerts = await obligationAlerts(efsp, facilityConfig);
  const alert = alerts.find(a => a.stripId === strip.stripId && a.obligationType === 'VOID_TIME_EXPIRED');
  assert.ok(alert, JSON.stringify(alerts));
  assert.equal(alert.severity, 'OVERDUE');
});

test('SCENARIO a void-expired flight released again loses its alert on the next tick (docs/adr/0067)', async () => {
  const efsp = createEfsp();
  const c = crew(efsp, ATC);
  let strip = await cleared(efsp, c, 'VOID2');
  strip = await advance(efsp, c.CD, 'CD', strip);   // READY: the void applies in any ground state
  answer(efsp, strip, { departureRelease: 'RELEASED', voidTimeUtc: Date.now() - 31 * MINUTE });

  const { ForwardingObligationMonitor } = await import('../src/efsp/forwarding-obligations.js');
  const monitor = new ForwardingObligationMonitor({
    boardStoreFor: efsp.boardStoreFor, flightDataStore: efsp.flightDataStore, facilityConfig, airspaceStore: efsp.airspaceStore,
  });
  assert.equal(monitor.tick(), true);
  assert.ok(monitor.getAll().some(a => a.stripId === strip.stripId && a.obligationType === 'VOID_TIME_EXPIRED'));

  answer(efsp, strip, { departureRelease: 'RELEASED', voidTimeUtc: Date.now() + 10 * MINUTE });
  assert.equal(monitor.tick(), true, 'the retraction is a change');
  assert.equal(monitor.getAll().some(a => a.stripId === strip.stripId), false, JSON.stringify(monitor.getAll()));
});

// ── 3. EDCT ──────────────────────────────────────────────────────────────

test('SCENARIO an EDCT slot: inside the window it goes, outside it waits at the takeoff clearance', async () => {
  const efsp = createEfsp();
  const c = crew(efsp, ATC);
  const slot = async (callsign, edct) => {
    let s = await cleared(efsp, c, callsign);
    s = mustAct(efsp, c.CD, 'CD', s, { kind: 'SetBlock', blockId: '14B', value: edct });
    return linedUpFrom(efsp, c, s);
  };
  const onTime = await slot('EDCT1', Date.now());
  const window = efsp.flightDataStore.getFlightData(onTime.flightDataId).assigned;
  assert.equal(window.edctWindowStartUtc, window.edctTimeUtc - 5 * MINUTE, '±5 minutes, derived');
  assert.equal(window.edctWindowEndUtc, window.edctTimeUtc + 5 * MINUTE);
  assert.equal((await advance(efsp, c.LC, 'LC', fresh(efsp, onTime))).state, 'DEPARTED');

  const early = await slot('EDCT2', Date.now() + 60 * MINUTE);
  await lapseNlaGuard(efsp.wallClock);
  assert.match(act(efsp, c.LC, 'LC', fresh(efsp, early), { kind: 'InvokeNla' }).detail, /EDCT window is not open yet/);
  const late = await slot('EDCT3', Date.now() - 60 * MINUTE);
  await lapseNlaGuard(efsp.wallClock);
  assert.match(act(efsp, c.LC, 'LC', fresh(efsp, late), { kind: 'InvokeNla' }).detail, /window has passed/);
});

// ── 4. call for release ──────────────────────────────────────────────────

test('SCENARIO call for release: a tighter window than an EDCT, and it bites the same way', async () => {
  const efsp = createEfsp();
  const c = crew(efsp, ATC);
  let strip = await cleared(efsp, c, 'CFR1');
  strip = mustAct(efsp, c.CD, 'CD', strip, { kind: 'SetBlock', blockId: '14C', value: Date.now() + 30 * MINUTE });
  const assigned = efsp.flightDataStore.getFlightData(strip.flightDataId).assigned;
  assert.equal(assigned.callForReleaseWindowStartUtc, assigned.callForReleaseTimeUtc - 2 * MINUTE);
  assert.equal(assigned.callForReleaseWindowEndUtc, assigned.callForReleaseTimeUtc + 1 * MINUTE,
    'asymmetric on purpose — −2/+1, not ±5 like an EDCT');
  strip = await linedUpFrom(efsp, c, strip);
  await lapseNlaGuard(efsp.wallClock);
  assert.match(act(efsp, c.LC, 'LC', fresh(efsp, strip), { kind: 'InvokeNla' }).detail, /call-for-release window is not open yet/);
});

async function linedUpFrom(efsp, c, strip) {
  strip = await advance(efsp, c.CD, 'CD', strip);
  strip = await advance(efsp, c.GC, 'GC', strip);
  strip = await advance(efsp, c.GC, 'GC', strip);
  return advance(efsp, c.LC, 'LC', strip);
}
