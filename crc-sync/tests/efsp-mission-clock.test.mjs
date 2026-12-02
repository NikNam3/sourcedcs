import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

// docs/adr/0079 — EFSP tells time by the injected mission clock, never by
// Date.now(). Every test here runs a fake clock set to a mission day seven years
// before the wall clock, so a single stray Date.now() shows up as a timestamp
// in the wrong decade rather than as a few milliseconds of drift.
const paths = withPaths('efsp-mission-clock-test-', { ...BOARD, ...MUTATION_LOG, CRCSYNC_EFSP_FACILITY_DIR: 'facilities' }).apply();
const tmpDir = paths.dir;

const { createEfsp } = await import('../src/efsp/index.js');
const { BoardStore } = await import('../src/efsp/board-store.js');
import { fullRules } from "./helpers/full-rules.mjs";
import { withPaths, BOARD, MUTATION_LOG } from './helpers/with-paths.mjs';
const { FlightDataStore } = await import('../src/efsp/flight-data-store.js');
const { ConformanceMonitor } = await import('../src/efsp/conformance.js');

const MISSION_0240Z = Date.UTC(2016, 5, 21, 2, 40, 0);

function fakeClock(t = MISSION_0240Z) {
  return { now: () => t, source: 'MISSION', set(v) { t = v; } };
}

function createStripMsg() {
  return {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'OPS',
    op: {
      kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main',
      flightData: { callsign: 'VIPER1', aircraftType: 'F16', wakeCategory: 'M', departureAirport: 'LTAG', destinationAirport: 'LTAC', route: 'DCT', requestedAltitude: '250' },
    },
  };
}

test('createEfsp stamps Strips, flight data, Position staffing and the Mutation log with mission time', () => {
  const clock = fakeClock();
  const efsp = createEfsp({ clock });
  assert.equal(efsp.clock, clock);
  const session = { controllerId: 'c1', who: 'Alice' };
  efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['OPS'] });
  const result = efsp.handleMessage(session, createStripMsg());
  assert.equal(result.ack.ok, true);

  const [strip] = efsp.boardStoreFor('INCIRLIK').getAll();
  assert.equal(strip.createdAt, MISSION_0240Z);
  assert.equal(strip.updatedAt, MISSION_0240Z);
  assert.equal(efsp.positionStoreFor('INCIRLIK').getAll().find(p => p.positionId === 'OPS').primary.since, MISSION_0240Z);

  const entry = efsp.mutationLog.readAll().find(e => e.stripId === strip.stripId);
  assert.equal(entry.at, MISSION_0240Z);
  assert.equal(entry.atSource, 'MISSION');
  assert.ok(entry.wallAt > MISSION_0240Z, 'the real write time is kept alongside, not instead');
});

test('the NLA status every Strip carries is computed at mission time', () => {
  const clock = fakeClock();
  let seen = null;
  const board = new BoardStore(new FlightDataStore(undefined, { clock }), fullRules({
    computeNla: (_strip, _flightData, now) => { seen = now; return null; },
  }), { clock });
  board.nlaStatusFor({ stripId: 's1', flightDataId: 'f1', state: 'HELD' });
  assert.equal(seen, MISSION_0240Z);
});

test('conformance measures the heading grace and the turn continuity on the wall clock from first sight; `since` stays mission time (docs/adr/0096)', () => {
  const clock = fakeClock();
  let wall = 1000;
  const cleared = MISSION_0240Z; // mission time: a stamp seven years from the wall clock's
  const flightData = { flightDataId: 'f1', clearance: { heading: { entries: [{ status: 'ACTIVE', parsed: 90, at: cleared }] }, altitude: { entries: [] } } };
  const monitor = new ConformanceMonitor({
    clock, wallClock: { now: () => wall },
    trackStore: { get: () => ({ course: 180, groundSpeed: 200, verticalSpeed: 0, alt: 3000 }) },
    flightDataStore: { getFlightData: () => flightData },
    correlationStore: { getAll: () => [{ flightDataId: 'f1', trackId: 't1', state: 'CORRELATED' }] },
    weather: () => ({}), transitionAltFt: () => 18000, indicatedAltFt: () => 10000,
    gridToMagnetic: (deg) => deg, // frames are conformance.test.mjs's concern
    config: { minGroundSpeedKt: 50, headingToleranceDeg: 5, headingTurnRateDegPerSec: 3, headingTurnMaxBankDeg: 25, headingGraceMarginSec: 15, headingPersistSec: 10, atAltitudeBandFt: 400, levelBustFt: 500, levelBustPersistSec: 3, wrongWayFpm: 500, wrongWayPersistSec: 5 },
  });
  // The track never turns toward 090, so the turn-continuity check (H163) counts from first sight, on the wall clock.
  clock.set(cleared); monitor.tick();
  assert.deepEqual(monitor.getAll(), [], 'first sight of the assignment');
  // The mission clock jumps (DCS pause, mission reload): the grace and the persistence do not care.
  clock.set(cleared + 3600000); wall += 5000; monitor.tick();
  assert.deepEqual(monitor.getAll(), [], 'not turning for 5 s of wall time: not yet the 10 s');
  wall += 5000; clock.set(cleared + 3601000); monitor.tick();
  const [{ alerts: [alert] }] = monitor.getAll();
  assert.equal(alert.kind, 'HEADING');
  assert.equal(alert.since, cleared, '`since` is mission time: when the turn last progressed');
});
