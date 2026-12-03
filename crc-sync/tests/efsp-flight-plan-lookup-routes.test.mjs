// The two DD1801 routes (src/app/http-routes.js) on createApp with a fake SOT: they serve the follower's kept answer,
// with `old` and `asOf` when the SOT client kept it while the SOT was unreachable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import crcLog from '../src/log.js';
import { withPaths, APP_PATHS } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const paths = withPaths('fpl-routes-', APP_PATHS, { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined } }).apply();
fs.writeFileSync(paths.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

const { createApp } = await import('../src/app.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const AS_OF = '2026-11-30T12:05:00.000Z';
const PLAN = {
  id: 'p1', aircraftId: 'VIPER1', submittedBy: { sub: 'user-sub-1', name: 'Alice' }, submittedAt: '2026-11-30T11:00:00.000Z',
  route: 'DCT', levelValue: '250', depAerodrome: 'LTAG', destAerodrome: 'LTAC', otherInfo: '', aircraftType: 'F-16C', wtc: 'M', depTime: '1300',
};

// A SOT that answers flight-plans.dd1801 with `answer` and NONE for anything else (the sim items).
function fakeSot(answer) {
  const handlers = new Map();
  return {
    get: async (domain, item) => (domain === 'flight-plans' && item === 'dd1801' ? answer : { state: 'NONE', reason: 'NO_VALUE' }),
    subscribe: (topics, h) => { for (const t of topics) handlers.set(t, h); return { close() {} }; },
    cue: (topic) => handlers.get(topic).onChange({ topic, seq: 1, payload: { op: 'add', id: 'p1' } }),
  };
}

async function boot(t, answer, clocks = {}) {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  const sot = fakeSot(answer);
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, getAptWeather: async () => ({}) });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), sot, env: { ...paths.env }, ...clocks });
  app.start();
  t.after(() => app.stop());
  sot.cue('flight-plans.dd1801');
  await settle();
  const srv = await new Promise((r) => { const s = app.http.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => srv.close());
  const jwt = 'x.' + Buffer.from(JSON.stringify({ name: 'ctrl' })).toString('base64url') + '.y';
  return async (p) => {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { headers: { Authorization: 'Bearer ' + jwt } });
    const text = await res.text();
    return { status: res.status, body: text.startsWith('{') ? JSON.parse(text) : text };
  };
}

test('GET /api/flight-plan-lookup/:cs answers the seed of the filed plan, unmarked when fresh', async (t) => {
  const get = await boot(t, { state: 'OK', value: [PLAN], asOf: AS_OF });
  const r = await get('/api/flight-plan-lookup/viper1');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    found: true,
    seed: { route: 'DCT', requestedAltitude: '250', departureAirport: 'LTAG', destinationAirport: 'LTAC', remarks: '', aircraftType: 'F16', wakeCategory: 'M', flightPlanDepartureTimeHhmm: '1300' },
  });
  const missing = await get('/api/flight-plan-lookup/GHOST1');
  assert.deepEqual([missing.status, missing.body], [404, { found: false, reason: 'no active flight plan for this callsign' }]);
});

test('the lookup\'s departure HHMM is on the mission clock: the plan\'s real 13:00Z at mission 06:00Z / wall 12:00Z is 0700', async (t) => {
  const clock = { t: Date.UTC(2026, 10, 30, 6, 0), source: 'MISSION', now() { return this.t; } };
  const wallClock = { now: () => Date.UTC(2026, 10, 30, 12, 0) };
  const get = await boot(t, { state: 'OK', value: [PLAN], asOf: AS_OF }, { clock, wallClock });
  const r = await get('/api/flight-plan-lookup/VIPER1');
  assert.equal(r.status, 200);
  assert.equal(r.body.seed.flightPlanDepartureTimeHhmm, '0700');
});

test('an old answer: the lookup carries old and asOf', async (t) => {
  const get = await boot(t, { state: 'OK', value: [PLAN], asOf: AS_OF, old: true });
  const lookup = await get('/api/flight-plan-lookup/VIPER1');
  assert.equal(lookup.status, 200);
  assert.deepEqual([lookup.body.found, lookup.body.old, lookup.body.asOf], [true, true, AS_OF]);
});

test('no OK answer: the lookup is 404 "flight plans unavailable"', async (t) => {
  const get = await boot(t, { state: 'NONE', reason: 'NOT_CONFIGURED' });
  assert.deepEqual(await get('/api/flight-plan-lookup/VIPER1'), { status: 404, body: { found: false, reason: 'flight plans unavailable' } });
});

test('the filed-plan list route is gone (DES-V26 §3)', async (t) => {
  const get = await boot(t, { state: 'OK', value: [PLAN], asOf: AS_OF });
  assert.equal((await get('/api/flight-plan-list')).status, 404);
});
