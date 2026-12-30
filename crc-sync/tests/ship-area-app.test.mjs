// The ship's area in the app (docs/adr/0222): createApp with a carrier's facility file starts, asks the one lookup where she is
// (until DCS shows her she has no area) and the sign-ons who is aboard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';
import { fakeSot } from './helpers/fake-sot.mjs';
import { theatersAnswer } from './helpers/reference-answers.mjs';
import { RECORDS, carrierWithArea, files } from './helpers/facsfac-kit.mjs';
import { STEERING, TANKER } from './helpers/ship-kit.mjs';
import { until } from './helpers/wait.mjs';
import { withPaths } from './helpers/with-paths.mjs';

const { createApp } = createRequire(import.meta.url)('../src/app.js');
const ok = (value) => ({ state: 'OK', asOf: 'test', value });

/** The app started with this carrier's file and FACSFAC's areas; `sent` is the Lua DCS got. */
async function boot(t, { carrier = carrierWithArea(), linkState = 'disconnected' } = {}) {
  const sent = [];
  const cap = crcLog.capture();
  const paths = withPaths('ship-area-app-', { CRCSYNC_CONFIG_DIR: 'config-empty', CRCSYNC_TERRAIN_CACHE_DIR: 'terrain', CRCSYNC_MISSION_SESSION_PATH: 'session.json' },
    { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined, CRCSYNC_SOT_URL: undefined, SOT_KEY_CRC_SYNC: undefined,
      CRCSYNC_EFSP_FACILITY_DIR: undefined, CRCSYNC_TERRAIN_SHIPPED_DIR: '' } });
  const config = paths.file('config-empty');
  for (const f of fs.readdirSync(config).filter(f => f.startsWith('efsp-facility-'))) fs.rmSync(path.join(config, f));
  for (const c of files(carrier)) fs.writeFileSync(path.join(config, `efsp-facility-${c.facility.toLowerCase()}.json`), JSON.stringify(c));
  const wallClock = { at: 1_000_000, now() { return this.at; } };
  const clock = { now: () => 1_000_000, source: 'SOT' };
  const sot = fakeSot('Syria', { answers: { 'theaters.all': theatersAnswer(), 'bookings.airspace': ok([]),
    'airspaces.all': ok(RECORDS.map(record => ({ key: `Syria/${record.airspaceId}`, version: 1, record }))) } });
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async (lua) => { sent.push(lua); return { ok: true, left: [], numbers: {} }; }, linkState });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), sot, env: paths.env, clock, wallClock });
  app.start();
  t.after(() => { app.stop(); app.server.close(); cap.stop(); paths.restore(); });
  const mission = { theatre: 'Syria', airports: [], waypoints: [], drawings: [], bullseye: { blue: null, red: null } };
  app.wsHub.setMissionData(mission);
  app.theaterContext.setMission(mission);
  await until(() => app.airspace.areas.state() === 'OK');
  for (const x of app.tickers) if (/^(flight|own|traffic|automation)/.test(x.name)) x.tick();
  return { app, grpcClient, sent, wallClock };
}
const SEEN = { id: 2453, name: 'Mother', type: 'CVN_72', category: 4, coalition: 3, lat: 34.5, lon: 34.5, alt: 0, heading: 0, course: 0, groundSpeed: 6, verticalSpeed: 0, group: 1299, numberInGroup: 1 };

test('the app with a carrier: FACSFAC\'s until she is measured and somebody is aboard', async (t) => {
  const { app, grpcClient } = await boot(t);
  const who = () => app.airspace.areas.jurisdictionAt({ lat: 34.5, lon: 34.5, altFt: 5000 }).positionIds;
  app.efsp.positionStores.get('CARRIER').setSignedOnPositions('u1', 'U1', ['CV_STRIKE']);
  assert.deepEqual(who(), ['FACSFAC'], 'nobody measures her yet');
  const shown = (hats) => app.flight.wire.snapshotFor({ controllerId: hats[0] }).places.map(p => p.id).filter(id => id.startsWith('CVN'));
  app.efsp.positionStores.get('FACSFAC').setSignedOnPositions('FACSFAC', 'F', ['FACSFAC']);
  assert.deepEqual(shown(['FACSFAC']), ['CVN72'], 'she and her plan are shown to the one whose airspace she is in');
  grpcClient.emit('unit', SEEN);
  app.tickers.find(x => x.name === 'ships').tick();
  const at = app.flight.lookupsFor.shipPosition('CVN72');
  assert.deepEqual([at.lat, at.lon, Math.round(at.kt)], [34.5, 34.5, 12]);
  assert.equal(app.flight.ships.observationOf('CVN72'), null, 'no weather in this test');
  assert.deepEqual(who(), ['CV_STRIKE']);
  app.efsp.positionStores.get('CARRIER').setSignedOnPositions('u1', 'U1', []);
  assert.deepEqual(who(), ['FACSFAC']);
});

test('her course by hand reaches DCS through the app\'s own queue, and her Positions are shown how she is steered', async (t) => {
  const carrier = carrierWithArea();
  carrier.ships.CVN72.steering = { ...structuredClone(STEERING), orders: true };
  const { app, grpcClient, sent } = await boot(t, { carrier, linkState: 'connected' });
  const tick = () => { for (const name of ['dcs-orders', 'ships', 'ship-steering']) app.tickers.find(x => x.name === name).tick(); };
  grpcClient.emit('unit', SEEN);
  tick();
  assert.equal(sent.filter(l => l.startsWith('-- ships route')).length, 0, 'no wind and no sea: no route');
  const steering = () => app.flight.lookupsFor(app.flight.store.world()).shipSteering('CVN72');
  assert.deepEqual([steering().isOrdered, steering().legs, steering().formation], [true, [], 'OPS']);
  const { version } = app.flight.store.world().places.CVN72.facts.shipOrder;
  const out = app.flight.store.apply({ source: 'controller', hat: 'CV_BRIDGE', sessionHats: ['CV_BRIDGE'], subjectId: 'CVN72', fact: 'shipOrder', kind: 'take', args: { courseDeg: 90, kt: 15 }, basedOnVersion: version });
  assert.ok(out.ok, JSON.stringify(out.refusal));
  tick();
  await until(() => sent.some(l => l.startsWith('-- ships route')));
  assert.match(sent.find(l => l.startsWith('-- ships route')), /\{"Mother",\{\{34\.5/);
});

test('her tanker is put on deck through the app\'s own queue, and DCS\'s word that somebody takes fuel reaches it', async (t) => {
  const carrier = carrierWithArea();
  carrier.ships.CVN72.tanker = { ...structuredClone(TANKER), orders: true };
  const { app, grpcClient, sent, wallClock } = await boot(t, { carrier, linkState: 'connected' });
  const tick = () => { grpcClient.emit('unit', SEEN); for (const name of ['dcs-orders', 'ships', 'ship-tankers']) app.tickers.find(x => x.name === name).tick(); };
  const plan = (kind, startAt) => {
    const { version } = app.flight.store.world().places.CVN72.facts.airPlan;
    const out = app.flight.store.apply({ source: 'controller', hat: 'CV_BRIDGE', sessionHats: ['CV_BRIDGE'], subjectId: 'CVN72', fact: 'airPlan', kind: 'add', args: { kind, startAt }, basedOnVersion: version });
    assert.ok(out.ok, JSON.stringify(out.refusal));
  };
  plan('LAUNCH', 1_600_000);
  plan('RECOVERY', 5_000_000);
  tick();
  await until(() => sent.some(l => l.includes('onboard_num')));
  wallClock.at += 25_000;
  tick();
  await until(() => sent.some(l => l.startsWith('-- tanker spawn')));
  assert.match(sent.find(l => l.startsWith('-- tanker spawn')), /Unit\.getByName\("Mother"\)/);
  assert.equal(app.flight.lookupsFor(app.flight.store.world()).shipTankers('CVN72').tankers[0].phase, 'COMING_UP');
  const events = [];
  app.flight.tankers.refuel = (e) => events.push(e);
  grpcClient.emit('refuel', { unit: 7, isOn: true });
  assert.deepEqual(events, [{ unit: 7, isOn: true }]);
  app.flight.deckUnits.crashed = (unit) => events.push(unit);
  grpcClient.emit('crash', { unit: 9 });
  assert.equal(events.at(-1), 9);
});
