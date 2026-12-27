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
import { until } from './helpers/wait.mjs';
import { withPaths } from './helpers/with-paths.mjs';

const { createApp } = createRequire(import.meta.url)('../src/app.js');
const ok = (value) => ({ state: 'OK', asOf: 'test', value });

test('the app with a carrier: FACSFAC\'s until she is measured and somebody is aboard', async (t) => {
  const cap = crcLog.capture();
  const paths = withPaths('ship-area-app-', { CRCSYNC_CONFIG_DIR: 'config-empty', CRCSYNC_TERRAIN_CACHE_DIR: 'terrain', CRCSYNC_MISSION_SESSION_PATH: 'session.json' },
    { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined, CRCSYNC_SOT_URL: undefined, SOT_KEY_CRC_SYNC: undefined,
      CRCSYNC_EFSP_FACILITY_DIR: undefined, CRCSYNC_TERRAIN_SHIPPED_DIR: '' } });
  const config = paths.file('config-empty');
  for (const f of fs.readdirSync(config).filter(f => f.startsWith('efsp-facility-'))) fs.rmSync(path.join(config, f));
  for (const c of files(carrierWithArea())) fs.writeFileSync(path.join(config, `efsp-facility-${c.facility.toLowerCase()}.json`), JSON.stringify(c));
  const clock = { now: () => 1_000_000, source: 'SOT' };
  const sot = fakeSot('Syria', { answers: { 'theaters.all': theatersAnswer(), 'bookings.airspace': ok([]),
    'airspaces.all': ok(RECORDS.map(record => ({ key: `Syria/${record.airspaceId}`, version: 1, record }))) } });
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null, linkState: 'disconnected' });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), sot, env: paths.env, clock, wallClock: { now: () => 1_000_000 } });
  app.start();
  t.after(() => { app.stop(); app.server.close(); cap.stop(); paths.restore(); });
  const mission = { theatre: 'Syria', airports: [], waypoints: [], drawings: [], bullseye: { blue: null, red: null } };
  app.wsHub.setMissionData(mission);
  app.theaterContext.setMission(mission);
  await until(() => app.airspace.areas.state() === 'OK');
  for (const x of app.tickers) if (/^(flight|own|traffic|automation)/.test(x.name)) x.tick();

  const who = () => app.airspace.areas.jurisdictionAt({ lat: 34.5, lon: 34.5, altFt: 5000 }).positionIds;
  app.efsp.positionStores.get('CARRIER').setSignedOnPositions('u1', 'U1', ['CV_STRIKE']);
  assert.deepEqual(who(), ['FACSFAC'], 'nobody measures her yet');
  grpcClient.emit('unit', { id: 2453, name: 'Mother', type: 'CVN_72', category: 4, coalition: 3, lat: 34.5, lon: 34.5, alt: 0, heading: 0, course: 0, groundSpeed: 6, verticalSpeed: 0, group: 1299, numberInGroup: 1 });
  app.tickers.find(x => x.name === 'ships').tick();
  const at = app.flight.lookupsFor.shipPosition('CVN72');
  assert.deepEqual([at.lat, at.lon, Math.round(at.kt)], [34.5, 34.5, 12]);
  assert.equal(app.flight.ships.observationOf('CVN72'), null, 'no weather in this test');
  assert.deepEqual(who(), ['CV_STRIKE']);
  app.efsp.positionStores.get('CARRIER').setSignedOnPositions('u1', 'U1', []);
  assert.deepEqual(who(), ['FACSFAC']);
});
