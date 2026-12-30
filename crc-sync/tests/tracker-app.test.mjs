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
const { projectPos } = require('../src/geo.js');
const { WIRE_PROTOCOL } = require('../src/wire-protocol.js');

const START = Date.UTC(2026, 11, 24, 9);
const NEAR = { lat: 37.2, lon: 35.42 };
/** LTAG 05's threshold and its true heading (config/efsp-facility-incirlik.json). */
const THRESHOLD = { lat: 36.99382, lon: 35.41255 };
const RUNWAY_DEG = 52.7;
const FIELD_M = 72;
const AWAY = { lat: 37.2, lon: 45 };      // no Incirlik radar reaches it
const MISSION = { theatre: 'Syria', waypoints: [], drawings: [], bullseye: { blue: null, red: null },
  airports: [{ name: 'Incirlik', displayName: 'Incirlik', category: 1, coalition: 3, lat: 37.0, lon: 35.42, alt: 70 }] };

/** The server with an approach controller and VIPER11 in the approach radar's sight; `w.at` is where it is. */
async function serverWithApproach(t) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: START }); // the sweep and the hub read Date
  const cap = crcLog.capture();
  const paths = withPaths('tracker-app-', { CRCSYNC_CONFIG_DIR: 'config-empty', CRCSYNC_TERRAIN_CACHE_DIR: 'terrain', CRCSYNC_MISSION_SESSION_PATH: 'session.json' },
    { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined, CRCSYNC_SOT_URL: undefined, SOT_KEY_CRC_SYNC: undefined,
      CRCSYNC_EFSP_FACILITY_DIR: undefined, CRCSYNC_TERRAIN_SHIPPED_DIR: '' } });
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, linkState: 'connected' });
  const w = { squawk: null, at: NEAR, contacts: new Map(), refused: [] };
  const srsClient = Object.assign(new EventEmitter(), { getTransponder: () => (w.squawk ? { squawk: Number(w.squawk), squawkStatus: 1, mode4: false } : null) });
  const still = fakeSot('Syria', { answers: { 'theaters.all': theatersAnswer(), 'airfields.all': airfieldsAnswer(['Syria']) } });
  const time = () => ({ state: 'OK', asOf: 'test', value: { zuluMs: Date.now(), theater: 'Syria', state: 'RUNNING' } });
  const sot = { ...still, get: async (domain, item) => (`${domain}.${item}` === 'sim.time' ? time() : still.get(domain, item)) };
  const app = createApp({ grpcClient, srsClient, sot, env: paths.env });
  app.start();
  t.after(() => { app.stop(); app.server.close(); cap.stop(); paths.restore(); });
  for (let i = 0; i < 20; i += 1) await new Promise(r => setImmediate(r)); // the SOT's answers
  grpcClient.emit('mission-load', structuredClone(MISSION));
  for (let i = 0; i < 20; i += 1) await new Promise(r => setImmediate(r));

  const { contacts } = w;
  let said = 0;
  const ws = Object.assign(new EventEmitter(), { readyState: 1, close() {}, send(raw) {
    const m = JSON.parse(raw);
    if (m.ok === false) w.refused.push(m.refusal);
    if (m.type === 'snapshot') { contacts.clear(); for (const c of m.tracks) contacts.set(c.id, c); }
    if (m.type === 'delta') { for (const c of m.updated ?? []) contacts.set(c.id, c); for (const id of m.gone ?? []) contacts.delete(id); }
  } });
  const hub = app.wsHub;
  hub._wss.clients.add(ws);
  hub._wss.emit('connection', ws, { url: `/feed?protocol=${WIRE_PROTOCOL}&client=test`, crcUser: { name: 'one' }, headers: {} });
  ws.emit('message', JSON.stringify({ type: 'efsp-set-positions', version: 1, facilityId: 'INCIRLIK', signedOn: ['AP', 'CD'] }));

  /** `n` seconds, with `each(i)` before every one. */
  w.seconds = async (n, each = () => {}) => {
    for (let i = 1; i <= n; i += 1) {
      each(i);
      grpcClient.emit('unit', { id: 7, name: 'jet', callsign: 'VIPER11', player: 'VIPER11', type: 'F-16C_50', coalition: 3, category: 1,
        alt: 3000, heading: 0, course: 0, groundSpeed: 0, verticalSpeed: 0, ...w.at, group: 7, numberInGroup: 1 });
      t.mock.timers.tick(1000);
      await new Promise(r => setImmediate(r));
    }
  };
  await w.seconds(20);
  assert.ok(contacts.has('7'), 'the approach radar has it');
  return Object.assign(w, { store: app.flight.store, tracker: app.flight.tracker, cap,
    fl: () => Object.values(app.flight.store.world().flights).find(f => f.callsign === 'VIPER11'),
    say: (type, body) => ws.emit('message', JSON.stringify({ type, version: 1, clientMutationId: `m${++said}`, hat: 'AP', subjectId: w.fl().id, ...body })) });
}

test('out of radar range the approach sees CST, then RADAR LOST; back in range its label is on the aircraft again', async (t) => {
  const w = await serverWithApproach(t);
  const { store, tracker, contacts, cap, fl, seconds } = w;
  ok(store, create('AP', 'VIPER11', { airborne: true, beacon: '4321' }));
  w.squawk = '4321';
  await seconds(10);
  assert.equal(fl().bindings.track, '7');
  assert.equal(fl().facts.control.values.holder, 'AP');
  if (fl().facts.radarId.state !== 'IDENTIFIED') ok(store, entry(store, 'AP', fl().id, 'radarId', 'identify'));

  const label = `cst:${fl().id}`;
  w.at = AWAY;
  await seconds(15);
  assert.deepEqual([tracker.coastOf(fl().id)?.state, fl().bindings.track, fl().facts.radarId.state], ['CST', undefined, 'IDENTIFIED']);
  assert.equal(contacts.get(label)?.coast, '7', 'the label coasts on the scope');
  assert.ok(Math.abs(contacts.get(label).lat - NEAR.lat) < 0.01);

  await seconds(30);
  assert.deepEqual([tracker.coastOf(fl().id)?.state, fl().facts.radarId.state, contacts.has(label)], ['LIST', 'CONTACT_LOST', false]);

  w.at = NEAR;
  await seconds(15);
  assert.deepEqual([tracker.coastOf(fl().id), fl().bindings.track, fl().facts.radarId.state], [null, '7', 'CONTACT_LOST'], 'the approach identifies it itself');
  assert.equal(contacts.get('7')?.label?.callsign, 'VIPER11');
  assert.deepEqual(cap.lines.filter(l => /ERROR/.test(l)), []);
});

/** On the runway's line, `m` metres past the threshold (before it: negative), on a 3 degree path. */
function onTheApproach(m, speed) {
  const [lat, lon] = projectPos(THRESHOLD.lat, THRESHOLD.lon, m < 0 ? RUNWAY_DEG + 180 : RUNWAY_DEG, Math.abs(m));
  return { lat, lon, alt: FIELD_M + Math.max(0, -m) * Math.tan(3 * Math.PI / 180), heading: RUNWAY_DEG, course: RUNWAY_DEG, groundSpeed: speed,
    verticalSpeed: m < 0 ? -speed * Math.sin(3 * Math.PI / 180) : 0 };
}

for (const squawk of [null, '4321']) {
  test(`a landing ${squawk ? 'with its code' : 'without a transponder'}: followed from 6 miles out to the roll-out, and the strip says so`, async (t) => {
    const w = await serverWithApproach(t);
    const { store, tracker, fl, seconds } = w;
    let m = -6 * 1852;
    let speed = 72;
    w.at = onTheApproach(m, speed);
    await seconds(15, () => { w.at = onTheApproach(m, 0); });
    ok(store, create('AP', 'VIPER11', { airborne: true, beacon: '4321' }));
    w.squawk = squawk;
    if (!squawk) w.say('flight-bind', { trackId: '7' });
    await seconds(3, () => { m += speed; w.at = onTheApproach(m, speed); });
    assert.equal(fl().bindings.track, '7');
    w.say('flight-entry', { text: 'LD 05', basedOn: { facts: Object.fromEntries(Object.entries(fl().facts).map(([name, fact]) => [name, fact.version])), relations: {} } });
    assert.deepEqual([w.refused, fl().facts.surface.values.runwayEnd], [[], 'LTAG/05']);
    const coasts = [];
    await seconds(190, () => {
      if (m > 0) speed = Math.max(8, speed - 3);
      m = Math.min(m + speed, 2400);
      w.at = onTheApproach(m, m >= 2400 ? 0 : speed);
      if (tracker.coastOf(fl().id) || fl().bindings.track !== '7') coasts.push(Math.round(m));
    });
    assert.deepEqual(coasts, [], 'metres from the threshold where the radars did not have it');
    assert.equal(fl().facts.surface.state, 'LANDED', JSON.stringify(fl().facts.surface));
  });
}
