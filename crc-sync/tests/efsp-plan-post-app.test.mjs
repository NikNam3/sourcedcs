// The plan poster wired into createApp (DES-V26 §3, V26-PLAN-1 Task 7): a `flight-plans.dd1801` answer posts through
// the follower, the `plan-post` ticker posts what becomes due, both deliver through the hub's one EFSP path; a restart
// on the same state posts nothing twice; a mission reset posts a plan in its window again at once. A fake SOT, an
// injected mission clock (06:00Z) and wall clock (19:00Z): the plan's P-time 19:30Z real is due on a 45 min lead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import crcLog from '../src/log.js';
import { withPaths, APP_PATHS } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';
import { steppedWallClock } from './helpers/efsp-scenario.mjs';
import { fakeWs } from './helpers/ws.mjs';

const paths = withPaths('efsp-plan-post-app-', APP_PATHS, { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined } }).apply();
fs.writeFileSync(paths.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

const { createApp } = await import('../src/app.js');
const { MissionSession } = await import('../src/mission-session.js');

const at = (h, m) => Date.UTC(2026, 11, 3, h, m);
const MIN = 60000;
const iso = (ms) => new Date(ms).toISOString();
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

function plan(over = {}) {
  return {
    id: 'p-1', aircraftId: 'VIPER11', flightRules: 'I', depAerodrome: 'LTAG', destAerodrome: 'LTAC', route: 'DCT',
    levelValue: 'F250', otherInfo: '', aircraftType: 'F-16C', wtc: 'M', numAircraft: '2', depTime: '1930',
    submittedAt: iso(at(18, 30)), ...over,
  };
}
const ok = (plans) => ({ state: 'OK', value: plans, asOf: iso(at(19, 0)) });

// A SOT whose flight-plans.dd1801 answer the test sets; `cue()` is the change event a sender's op sends.
function fakeSot(answer) {
  const handlers = new Map();
  const sot = {
    answer,
    get: async (domain, item) => (domain === 'flight-plans' && item === 'dd1801' ? sot.answer : { state: 'NONE', reason: 'NO_VALUE' }),
    subscribe: (topics, h) => { for (const t of topics) handlers.set(t, h); return { close() {} }; },
    cue: (op = 'add') => handlers.get('flight-plans.dd1801').onChange({ topic: 'flight-plans.dd1801', seq: 1, payload: { op, id: 'p-1' } }),
  };
  return sot;
}

/** Its own Board snapshot and Mutation log, so a restart (`env` again) reads only this test's state. */
function ownEnv() {
  const own = fs.mkdtempSync(path.join(paths.dir, 'run-'));
  return { ...paths.env, CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: path.join(own, 'board.json'), CRCSYNC_EFSP_MUTATION_LOG_PATH: path.join(own, 'mutations.jsonl') };
}

function boot(t, { env, answer, wallClock = steppedWallClock(at(19, 0)) }) {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  const sot = fakeSot(answer);
  const clock = { t: at(6, 0), source: 'MISSION', now() { return this.t; } };
  const missionSession = new MissionSession({ path: null });
  missionSession.apply({ state: 'OK', asOf: 'x', value: { id: 'A', seq: 1, reason: 'FIRST', theater: 'Syria', fingerprint: null, startedZuluMs: null, reset: 'NO' } });
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, getAptWeather: async () => ({}) });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), sot, clock, wallClock, missionSession, env });
  app.start();
  t.after(() => app.stop());
  return { app, sot, clock, wallClock, missionSession, ticker: Object.fromEntries(app.tickers.map((x) => [x.name, x.tick])) };
}

/** A client signed on to INCIRLIK's OPS, on the started hub's server. */
function client(app) {
  const ws = fakeWs();
  app.wsHub._wss.clients.add(ws);
  app.wsHub._onConnect(ws, { crcUser: { name: 'ops' } });
  app.wsHub._onMessage(ws, app.wsHub._sessions.get(ws), JSON.stringify({ type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['OPS'] }));
  ws.sent.length = 0;
  return ws;
}

const live = (app) => app.efsp.boardStoreFor('INCIRLIK').getAll().filter((s) => s.state !== 'DROPPED');
const stripIdsIn = (ws) => ws.of('efsp-board-delta').filter((d) => d.facilityId === 'INCIRLIK').flatMap((d) => ((d.strips || {}).updated || []).map((s) => s.stripId));

test('a plan cued on flight-plans.dd1801 posts, and its board-delta reaches a connected client', async (t) => {
  const h = boot(t, { env: ownEnv(), answer: ok([plan()]) });
  const ws = client(h.app);
  h.sot.cue();
  await settle();
  const [strip] = live(h.app);
  assert.ok(strip, 'a posted Strip');
  assert.equal(strip.state, 'PROPOSED');
  assert.equal(h.app.efsp.flightDataStore.getFlightData(strip.flightDataId).planRef.planId, 'p-1');
  assert.deepEqual(stripIdsIn(ws), [strip.stripId]);
});

test('the plan-post ticker posts a plan that becomes due', async (t) => {
  const h = boot(t, { env: ownEnv(), answer: ok([plan({ depTime: '2000' })]) });
  const ws = client(h.app);
  h.sot.cue();
  await settle();
  assert.equal(live(h.app).length, 0, 'not due at 19:00Z (P 20:00Z, 45 min lead)');
  h.wallClock.step(20 * MIN);
  h.ticker['plan-post']();
  const [strip] = live(h.app);
  assert.ok(strip, 'posted by the ticker');
  assert.deepEqual(stripIdsIn(ws), [strip.stripId]);
});

test('an amend event updates the same Strip', async (t) => {
  const h = boot(t, { env: ownEnv(), answer: ok([plan()]) });
  h.sot.cue();
  await settle();
  const [strip] = live(h.app);
  const ws = client(h.app);
  h.sot.answer = ok([plan({ route: 'DCT KAYSE DCT', amendedAt: iso(at(18, 50)) })]);
  h.sot.cue('amend');
  await settle();
  const after = live(h.app);
  assert.deepEqual(after.map((s) => s.stripId), [strip.stripId]);
  assert.equal(h.app.efsp.flightDataStore.getFlightData(strip.flightDataId).filed.route, 'DCT KAYSE DCT');
  assert.deepEqual(stripIdsIn(ws), [strip.stripId]);
});

test('a restart on the same state posts no second Strip', async (t) => {
  const env = ownEnv();
  const first = boot(t, { env, answer: ok([plan()]) });
  first.sot.cue();
  await settle();
  const [posted] = live(first.app);
  assert.ok(posted, 'posted before the restart');
  const again = boot(t, { env, answer: ok([plan()]) });
  const planIdOf = (app, strip) => app.efsp.flightDataStore.getFlightData(strip.flightDataId).planRef.planId;
  assert.deepEqual(live(again.app).map((s) => s.stripId), [posted.stripId], 'the Strip came back from the snapshot');
  again.sot.cue();
  await settle();
  again.ticker['plan-post']();
  const after = live(again.app);
  assert.deepEqual(after.map((s) => s.stripId), [posted.stripId], 'the persisted Strip is the plan\'s, nothing posted twice');
  assert.equal(planIdOf(again.app, after[0]), 'p-1');
});

test('a mission reset: a plan in its window posts again at once', async (t) => {
  const h = boot(t, { env: ownEnv(), answer: ok([plan()]) });
  h.sot.cue();
  await settle();
  const [before] = live(h.app);
  const ws = client(h.app);
  h.missionSession.apply({ state: 'OK', asOf: 'x', value: { id: 'B', seq: 2, reason: 'MISSION_CHANGED', theater: 'Syria', fingerprint: null, startedZuluMs: null, reset: 'YES' } });
  const after = live(h.app).find((s) => s.stripId !== before.stripId);
  assert.equal(live(h.app).length, 1, 'the reset dropped the old Strip (the roll-over sweep archived it)');
  assert.ok(after, 'posted again in the same roll');
  assert.notEqual(after.stripId, before.stripId);
  assert.equal(h.app.efsp.flightDataStore.getFlightData(after.flightDataId).planRef.planId, 'p-1');
  assert.ok(stripIdsIn(ws).includes(after.stripId), 'its delta reached the client');
});
