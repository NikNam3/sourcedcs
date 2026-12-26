// A strip's track through the whole server (docs/adr/0213): createApp with the shipped Incirlik, an approach controller on a real
// hub session, and an aircraft that leaves the radars' range and comes back. Clocks and tickers by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';
import { fakeSot } from './helpers/fake-sot.mjs';
import { airfieldsAnswer, theatersAnswer } from './helpers/reference-answers.mjs';
import { create, entry, ok } from './helpers/flight-store-kit.mjs';
import { withPaths } from './helpers/with-paths.mjs';

const require = createRequire(import.meta.url);
const { createApp } = require('../src/app.js');
const { WIRE_PROTOCOL } = require('../src/wire-protocol.js');

const START = Date.UTC(2026, 11, 24, 9);
const NEAR = { lat: 37.2, lon: 35.42 };
const AWAY = { lat: 37.2, lon: 45 };      // no Incirlik radar reaches it
const MISSION = { theatre: 'Syria', waypoints: [], drawings: [], bullseye: { blue: null, red: null },
  airports: [{ name: 'Incirlik', displayName: 'Incirlik', category: 1, coalition: 3, lat: 37.0, lon: 35.42, alt: 70 }] };

test('out of radar range the approach sees CST, then RADAR LOST; back in range its label is on the aircraft again', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: START }); // the sweep and the hub read Date
  const cap = crcLog.capture();
  const paths = withPaths('tracker-app-', { CRCSYNC_CONFIG_DIR: 'config-empty', CRCSYNC_TERRAIN_CACHE_DIR: 'terrain', CRCSYNC_MISSION_SESSION_PATH: 'session.json' },
    { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined, CRCSYNC_SOT_URL: undefined, SOT_KEY_CRC_SYNC: undefined,
      CRCSYNC_EFSP_FACILITY_DIR: undefined, CRCSYNC_TERRAIN_SHIPPED_DIR: '' } });
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, linkState: 'connected' });
  let squawk = null;
  const srsClient = Object.assign(new EventEmitter(), { getTransponder: () => (squawk ? { squawk: Number(squawk), squawkStatus: 1, mode4: false } : null) });
  const still = fakeSot('Syria', { answers: { 'theaters.all': theatersAnswer(), 'airfields.all': airfieldsAnswer(['Syria']) } });
  const time = () => ({ state: 'OK', asOf: 'test', value: { zuluMs: Date.now(), theater: 'Syria', state: 'RUNNING' } });
  const sot = { ...still, get: async (domain, item) => (`${domain}.${item}` === 'sim.time' ? time() : still.get(domain, item)) };
  const app = createApp({ grpcClient, srsClient, sot, env: paths.env });
  app.start();
  t.after(() => { app.stop(); app.server.close(); cap.stop(); paths.restore(); });
  for (let i = 0; i < 20; i += 1) await new Promise(r => setImmediate(r)); // the SOT's answers
  grpcClient.emit('mission-load', structuredClone(MISSION));
  for (let i = 0; i < 20; i += 1) await new Promise(r => setImmediate(r));

  const contacts = new Map();
  const ws = Object.assign(new EventEmitter(), { readyState: 1, close() {}, send(raw) {
    const m = JSON.parse(raw);
    if (m.type === 'snapshot') { contacts.clear(); for (const c of m.tracks) contacts.set(c.id, c); }
    if (m.type === 'delta') { for (const c of m.updated ?? []) contacts.set(c.id, c); for (const id of m.gone ?? []) contacts.delete(id); }
  } });
  const hub = app.wsHub;
  hub._wss.clients.add(ws);
  hub._wss.emit('connection', ws, { url: `/feed?protocol=${WIRE_PROTOCOL}&client=test`, crcUser: { name: 'one' }, headers: {} });
  ws.emit('message', JSON.stringify({ type: 'efsp-set-positions', version: 1, facilityId: 'INCIRLIK', signedOn: ['AP', 'CD'] }));

  let at = NEAR;
  const seconds = async (n) => {
    for (let i = 0; i < n; i += 1) {
      grpcClient.emit('unit', { id: 7, name: 'jet', callsign: 'VIPER11', player: 'VIPER11', type: 'F-16C_50', coalition: 3, category: 1,
        ...at, alt: 3000, heading: 0, course: 0, groundSpeed: 0, verticalSpeed: 0, group: 7, numberInGroup: 1 });
      t.mock.timers.tick(1000);
      await new Promise(r => setImmediate(r));
    }
  };
  await seconds(20);
  assert.ok(contacts.has('7'), 'the approach radar has it');

  const { store, tracker } = app.flight;
  const fl = () => Object.values(store.world().flights).find(f => f.callsign === 'VIPER11');
  ok(store, create('AP', 'VIPER11', { airborne: true, beacon: '4321' }));
  squawk = '4321';
  await seconds(10);
  assert.equal(fl().bindings.track, '7');
  assert.equal(fl().facts.control.values.holder, 'AP');
  if (fl().facts.radarId.state !== 'IDENTIFIED') ok(store, entry(store, 'AP', fl().id, 'radarId', 'identify'));

  const label = `cst:${fl().id}`;
  at = AWAY;
  await seconds(15);
  assert.deepEqual([tracker.coastOf(fl().id)?.state, fl().bindings.track, fl().facts.radarId.state], ['CST', undefined, 'IDENTIFIED']);
  assert.equal(contacts.get(label)?.coast, '7', 'the label coasts on the scope');
  assert.ok(Math.abs(contacts.get(label).lat - NEAR.lat) < 0.01);

  await seconds(30);
  assert.deepEqual([tracker.coastOf(fl().id)?.state, fl().facts.radarId.state, contacts.has(label)], ['LIST', 'CONTACT_LOST', false]);

  at = NEAR;
  await seconds(15);
  assert.deepEqual([tracker.coastOf(fl().id), fl().bindings.track, fl().facts.radarId.state], [null, '7', 'CONTACT_LOST'], 'the approach identifies it itself');
  assert.equal(contacts.get('7')?.label?.callsign, 'VIPER11');
  assert.deepEqual(cap.lines.filter(l => /ERROR/.test(l)), []);
});
