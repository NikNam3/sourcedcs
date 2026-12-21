// crc-sync serves no DD1801 route: the flight runtime reads the plans itself (flight-runtime/plans/), and the old
// Board's routes stay gone. On createApp with a fake SOT that holds a plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import crcLog from '../src/log.js';
import { withPaths, APP_PATHS } from './helpers/with-paths.mjs';

const paths = withPaths('fpl-routes-', APP_PATHS, { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined } }).apply();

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

test('the old Board\'s plan routes are gone: the filed-plan list (DES-V26 §3) and the CreateStrip lookup', async (t) => {
  const get = await boot(t, { state: 'OK', value: [PLAN], asOf: AS_OF });
  assert.equal((await get('/api/flight-plan-list')).status, 404);
  assert.equal((await get('/api/flight-plan-lookup/VIPER1')).status, 404);
});
