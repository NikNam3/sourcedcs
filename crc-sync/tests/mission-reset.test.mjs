import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crcLog from '../src/log.js';
import { withPaths, APP_PATHS } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

// The mission reset (docs/adr/0108, decisions.md H108): the SOT's sim.mission says when a mission rolled and whether the Board
// is cleared (`reset`); crc-sync follows it (mission-session.js `apply`). createApp with a fake gRPC client, so the real wiring
// (mission-session.js -> app.js -> efsp.resetForMission -> deliverEfsp -> the archiver's roll-over sweep) is what is judged.
// Every path points into a temp dir BEFORE anything under src/ is required.

const paths = withPaths('mission-reset-', APP_PATHS, { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined } }).apply();
const tmpDir = paths.dir;

const { createApp } = await import('../src/app.js');
const { crew, mustAct, airborneDeparture, handedToCenter, mustCarrierAct, DEPARTURE_FLIGHT_DATA } = await import('./helpers/efsp-scenario.mjs');

const STAFF = { OPS: 'INCIRLIK', AP: 'INCIRLIK', LC: 'INCIRLIK', CTR: 'CENTER', CV_PRIFLY: 'CARRIER' };
const T0 = Date.UTC(2016, 5, 21, 2, 40, 0);

function quiet() { const cap = crcLog.capture(); return cap; }

function wipeState() {
  for (const [k, v] of Object.entries(APP_PATHS)) {
    if (k === 'CRCSYNC_CONFIG_DIR' || k === 'CRCSYNC_TERRAIN_CACHE_DIR' || k.startsWith('CRCSYNC_EFSP_FACILITY')) continue;
    fs.rmSync(path.join(tmpDir, v), { force: true });
  }
  fs.writeFileSync(path.join(tmpDir, APP_PATHS.CRCSYNC_EFSP_AIRSPACES_PATH.split('/').pop()), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
}

/** An app on a fake gRPC client, started, with every frame it delivers captured. */
function boot() {
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, getAptWeather: async () => ({}) });
  const srsClient = new EventEmitter();
  const app = createApp({ grpcClient, srsClient, sot: null, env: { ...paths.env } }); // the test is the SOT: it applies answers
  const frames = [];
  const real = app.wsHub.deliverEfsp.bind(app.wsHub);
  app.wsHub.deliverEfsp = (f) => { frames.push(...[].concat(f)); return real(f); };
  app.start();
  return { app, grpcClient, frames, c: crew(app.efsp, STAFF) };
}

const live = (efsp) => ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER'].flatMap(f => (efsp.boardStoreFor(f) ? efsp.boardStoreFor(f).getAll() : []).filter(s => s.state !== 'DROPPED'));
const runwayStatus = (efsp) => efsp.runwayStatusStore.getRunwayStatus('INCIRLIK');

/** A running mission with a busy Board: two flights, one of them handed to CENTER, a closed runway, a carrier Case. */
function seed(h) {
  const { app, c } = h;
  const efsp = app.efsp;
  const one = airborneDeparture(efsp, c);
  handedToCenter(efsp, c, one);
  airborneDeparture(efsp, c, { ...DEPARTURE_FLIGHT_DATA, callsign: 'COBRA2' });
  const rs = runwayStatus(efsp);
  const closed = efsp.handleMessage(c.LC.session, {
    version: 1, type: 'efsp-runway-status-mutation', clientMutationId: crypto.randomUUID(), facilityId: 'INCIRLIK',
    baseRev: rs.rev, actingPositionId: 'LC', op: { kind: 'CloseRunway', runwayId: rs.runways[0].runwayId },
  }).ack;
  assert.equal(closed.ok, true, JSON.stringify(closed));
  mustCarrierAct(efsp, c.CV_PRIFLY, 'CV_PRIFLY', { kind: 'SetCarrierState', field: 'case', value: 'II' });
  assert.ok(live(efsp).length >= 3, 'the Board has live Strips');
  assert.equal(runwayStatus(efsp).runways[0].status, 'CLOSED');
}

/** The SOT answers sim.mission with mission `id` (an OK answer, as the follower reads it). */
function mission(h, id, { reason = 'MISSION_CHANGED', fingerprint = `Syria:${id}`, reset = 'NO' } = {}) {
  h.app.missionSession.apply({ state: 'OK', asOf: 'x', value: { id, seq: 1, reason, theater: 'Syria', fingerprint, startedZuluMs: T0, reset } });
}

function assertUntouched(h) {
  const efsp = h.app.efsp;
  assert.ok(live(efsp).length >= 3, 'the live Strips are still there');
  assert.equal(runwayStatus(efsp).runways[0].status, 'CLOSED');
  assert.equal(efsp.carrierStore.caseValue(), 'II');
  assert.equal(h.frames.length, 0, 'nothing was delivered');
  assert.equal(efsp.mutationLog.readAll().filter(e => e.op === 'MissionReset').length, 0);
}

function assertCleared(h) {
  const efsp = h.app.efsp;
  assert.equal(live(efsp).length, 0, 'every live Strip is DROPPED');
  assert.equal(runwayStatus(efsp).runways[0].status, 'OPEN', 'the runway works are over');
  assert.equal(efsp.carrierStore.caseValue(), efsp.carrierStore._fresh(efsp.carrierStore.defaultHullId).recoveryCase.value);
}

function boardFrames(h) { return h.frames.filter(f => f.type === 'efsp-board-delta'); }

test('same mission: the same id again (a SOT reconnect, a resync) clears nothing', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const h = boot(); t.after(() => h.app.stop());
  mission(h, 'A', { reason: 'FIRST' });
  seed(h);
  mission(h, 'A', { reason: 'FIRST' });
  mission(h, 'A', { reason: 'FIRST' });
  assert.equal(h.app.missionSession.currentSeq(), 1);
  assertUntouched(h);
});

test('crc-sync restart with the persisted Board onto the same running mission clears nothing', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const first = boot();
  mission(first, 'A', { reason: 'FIRST' });
  seed(first);
  first.app.efsp.persist();
  first.app.stop();

  const h = boot(); t.after(() => h.app.stop());
  assert.ok(live(h.app.efsp).length >= 3, 'the Board came back from disk');
  mission(h, 'A', { reason: 'FIRST' });
  assert.equal(h.app.missionSession.currentSeq(), 1);
  assert.ok(live(h.app.efsp).length >= 3);
  assert.equal(runwayStatus(h.app.efsp).runways[0].status, 'CLOSED');
  assert.equal(h.app.efsp.mutationLog.readAll().filter(e => e.op === 'MissionReset').length, 0);
});

test('a different mission (reset YES) clears the Board in one audited pass per Board and tells every client', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const h = boot(); t.after(() => h.app.stop());
  mission(h, 'A', { reason: 'FIRST' });
  seed(h);
  const airspaces = h.app.efsp.airspaceStore.getAll().length;
  const log0 = h.app.efsp.mutationLog.readAll().length;
  const carrierSeq = h.app.efsp.carrierStore.currentSeq;

  mission(h, 'B', { reset: 'YES' });
  assertCleared(h);
  const entries = h.app.efsp.mutationLog.readAll().slice(log0);
  const summaries = entries.filter(e => e.op === 'MissionReset' && e.strips !== undefined);
  assert.ok(summaries.length >= 2, 'one summary line per Board that had Strips (INCIRLIK and CENTER)');
  assert.ok(summaries.every(e => e.actorId === 'system' && e.actingPositionId === null && e.reason === 'mission-reset'));
  assert.equal(summaries.reduce((n, e) => n + e.strips, 0) > 0, true);
  assert.ok(entries.filter(e => e.op === 'MissionResetStrip').every(e => e.before.state !== 'DROPPED' && e.after.state === 'DROPPED'));
  // the traffic count reads those drops like any other
  assert.ok(entries.some(e => e.op === 'MissionResetStrip'));
  // the clients converge through the ordinary deltas
  const deltas = boardFrames(h);
  assert.ok(deltas.length >= 1);
  const gone = new Set(deltas.flatMap(f => f.strips.gone));
  assert.ok(gone.size >= 3, 'the dropped Strips are `gone` in the deltas');
  // DESK-NOTICES (H108): the reset's own deltas say so, with the count each Board dropped (the archiver's later deltas do not)
  const marked = deltas.filter(f => f.missionReset);
  assert.ok(marked.length >= 2 && marked.length < deltas.length + 1);
  assert.ok(marked.every(f => Number.isFinite(f.missionReset.at) && f.missionReset.strips > 0));
  assert.equal(marked.reduce((n, f) => n + f.missionReset.strips, 0), summaries.reduce((n, e) => n + e.strips, 0));
  assert.ok(h.frames.some(f => f.type === 'efsp-runway-status-delta'));
  assert.ok(h.frames.some(f => f.type === 'efsp-carrier-delta' && f.carrierSeq > carrierSeq));
  // configuration is untouched
  assert.equal(h.app.efsp.airspaceStore.getAll().length, airspaces);
  // persisted
  const saved = JSON.parse(fs.readFileSync(process.env.CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH, 'utf8'));
  assert.equal(Object.values(saved.boards).flatMap(b => b.strips).filter(s => s.state !== 'DROPPED').length, 0);
});

test('a new mission with reset NO (a bare mission_start the SOT did not confirm) rolls the session and clears nothing', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const h = boot(); t.after(() => h.app.stop());
  mission(h, 'A', { reason: 'FIRST' });
  seed(h);
  mission(h, 'B', { reason: 'MISSION_START', fingerprint: 'Syria:A', reset: 'PENDING' });
  assert.equal(h.app.missionSession.current().reason, 'MISSION_START', 'it is a new session');
  assert.equal(h.app.missionSession.currentSeq(), 2);
  mission(h, 'B', { reason: 'MISSION_START', fingerprint: 'Syria:A', reset: 'NO' });
  assertUntouched(h);
});

test('mission_start for the same .miz: PENDING clears nothing, then YES on the same id clears', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const h = boot(); t.after(() => h.app.stop());
  mission(h, 'A', { reason: 'FIRST' });
  seed(h);
  mission(h, 'B', { reason: 'MISSION_START', fingerprint: 'Syria:A', reset: 'PENDING' });
  assert.ok(live(h.app.efsp).length >= 3, 'the roll alone does not clear it');
  mission(h, 'B', { reason: 'MISSION_START', fingerprint: 'Syria:A', reset: 'YES' }); // the SOT saw the clock back at the start
  assertCleared(h);
  assert.equal(h.app.efsp.mutationLog.readAll().filter(e => e.op === 'MissionReset' && e.strips !== undefined).length >= 2, true);
});

test('a CLOCK_STEP_BACK roll with reset YES clears', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const h = boot(); t.after(() => h.app.stop());
  mission(h, 'A', { reason: 'FIRST' });
  seed(h);
  mission(h, 'C', { reason: 'CLOCK_STEP_BACK', fingerprint: 'Syria:A', reset: 'YES' });
  assert.equal(h.app.missionSession.current().reason, 'CLOCK_STEP_BACK');
  assertCleared(h);
});

test('a reset of an empty Board delivers no Strip delta and writes no Strip entries', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const h = boot(); t.after(() => h.app.stop());
  mission(h, 'A', { reason: 'FIRST' });
  seed(h);
  mission(h, 'B', { reset: 'YES' });
  assertCleared(h);
  const n = boardFrames(h).length;
  const log0 = h.app.efsp.mutationLog.readAll().length;
  mission(h, 'C', { reset: 'YES' }); // another mission again, on an empty Board
  assert.equal(boardFrames(h).length, n, 'no Strip delta');
  assert.equal(h.app.efsp.mutationLog.readAll().slice(log0).filter(e => e.op === 'MissionResetStrip').length, 0);
});

test('a TOFI exchange in ACTIVE state does not block the reset (the flight no longer exists)', (t) => {
  const cap = quiet(); t.after(() => cap.stop());
  wipeState();
  const h = boot(); t.after(() => h.app.stop());
  mission(h, 'A', { reason: 'FIRST' });
  const strip = airborneDeparture(h.app.efsp, h.c);
  const board = h.app.efsp.boardStoreFor('INCIRLIK');
  board.getStrip(strip.stripId).tofiCoordination = { direction: 'OUT', state: 'ACTIVE', peerFacilityId: 'TACTICAL', peerStripId: 'x' };
  const r = board.resetForMission({ session: { seq: 9, reason: 'TEST' } });
  assert.deepEqual(r.dropped, [strip.stripId]);
  assert.equal(board.getStrip(strip.stripId).state, 'DROPPED');
});
