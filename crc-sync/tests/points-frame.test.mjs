// The published points on the wire (docs/adr/0193): the point index's `published`, so a point the mission has is not in it
// and a squadron route's fix is where the routes have it. The names and places are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';
import { IR107 } from './helpers/airspaces.mjs';
import { fakeSot } from './helpers/fake-sot.mjs';
import { sleep, until } from './helpers/wait.mjs';
import { withPaths } from './helpers/with-paths.mjs';
import { fakeWs } from './helpers/ws.mjs';
const require = createRequire(import.meta.url);
const WsHub = require('../src/ws-hub.js');
const TrackStore = require('../src/tracks.js');
const CollaborativeStore = require('../src/collab-store.js');
const { createApp } = require('../src/app.js');
const { buildPointIndex } = require('../src/airspace/geometry/point-index.js');
const { pointsFrame } = require('../src/points/points-frame.js');

const point = (name, over = {}) => ({ name, lat: 37.5, lon: 35.25, boundary: false, ...over });
const PUBLISHED = [point('QQBBB', { navaid: 'VOR/DME' }), point('QQAAA', { boundary: true }), point('WEST1')];
const mission = (...names) => ({ theatre: 'Syria', airports: [], drawings: [], waypoints: names.map(name => ({ name, lat: 36, lon: 34 })) });
const names = (frame) => frame.points.map(p => p.name);

test('the frame holds the index\'s published points, by name', () => {
  assert.deepEqual(pointsFrame(buildPointIndex(mission('WEST1'), [], PUBLISHED)), { version: 1, type: 'published-points',
    points: [{ name: 'QQAAA', lat: 37.5, lon: 35.25, boundary: true, navaid: null }, { name: 'QQBBB', lat: 37.5, lon: 35.25, boundary: false, navaid: 'VOR/DME' }] });
});

test('no mission: an empty list', () => {
  assert.deepEqual(pointsFrame(null), { version: 1, type: 'published-points', points: [] });
});

/** A hub whose published points are an index over its own mission; one client is connected. */
function hubWith(published) {
  const now = { published, fixes: [] };
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(),
    publishedPoints: () => pointsFrame(hub.getMissionData() && buildPointIndex(hub.getMissionData(), now.fixes, now.published)) });
  hub._wss = { clients: new Set() };
  const connect = () => { const ws = fakeWs(); hub._wss.clients.add(ws); hub._onConnect(ws, { crcUser: { sub: 'c', name: 'C' } }); return ws; };
  return { hub, now, connect };
}

test('a new connection gets it right after init', () => {
  const { hub, connect } = hubWith(PUBLISHED);
  assert.deepEqual(names(connect().of('published-points')[0]), []);
  hub.setMissionData(mission('WEST1'));
  const { sent } = connect();
  const init = sent.findIndex(m => m.type === 'init');
  assert.equal(sent[init + 1].type, 'published-points');
  assert.deepEqual(names(sent[init + 1]), ['QQAAA', 'QQBBB']);
});

test('a new mission is followed by a new frame', () => {
  const { hub, connect } = hubWith(PUBLISHED);
  const ws = connect();
  hub.setMissionData(mission('WEST1'));
  ws.sent.length = 0;
  hub.setMissionData(mission('QQAAA'));
  assert.deepEqual(ws.sent.slice(0, 2).map(m => m.type), ['init', 'published-points']);
  assert.deepEqual(names(ws.sent[1]), ['QQBBB', 'WEST1']);
  hub.setMissionData(mission('QQAAA'));
  assert.equal(ws.of('published-points').length, 2, 'after every init');
});

test('it is sent when the points or the route fixes change, and not when they are the same', () => {
  const { hub, now, connect } = hubWith(PUBLISHED);
  const ws = connect();
  hub.setMissionData(mission('WEST1'));
  ws.sent.length = 0;
  hub.sendPublishedPoints();
  assert.equal(ws.sent.length, 0);
  now.published = [point('QQAAA')];
  hub.sendPublishedPoints();
  now.fixes = [{ name: 'QQAAA', lat: 36.72, lon: 33.45 }];
  hub.sendPublishedPoints();
  assert.deepEqual(ws.sent.map(m => m.points.map(p => [p.name, p.lat])), [[['QQAAA', 37.5]], [['QQAAA', 36.72]]]);
});

test('in the app, the map and the routes have a point in one place, whichever of the SOT\'s answers comes first', async (t) => {
  const cap = crcLog.capture();
  const paths = withPaths('points-frame-', { CRCSYNC_CONFIG_DIR: 'config-empty', CRCSYNC_TERRAIN_CACHE_DIR: 'terrain', CRCSYNC_MISSION_SESSION_PATH: 'session.json' },
    { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined, CRCSYNC_SOT_URL: undefined, SOT_KEY_CRC_SYNC: undefined, CRCSYNC_TERRAIN_SHIPPED_DIR: '' } });
  const ok = (value) => ({ state: 'OK', asOf: 'test', value });
  const record = { lat: 38, lon: 36, boundary: false, entry: null, exit: null, source: 'AIP-TR', cycle: '2026-11-26' };
  const sot = fakeSot('Syria', { answers: { 'points.published': ok(['ALFA', 'QQAAA'].map(key => ({ key, record }))),
    'airspaces.all': ok([{ key: 'Syria/IR-107', version: 1, record: IR107 }]), 'bookings.airspace': ok([]) } });
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), sot, env: paths.env });
  t.after(() => { app.stop(); app.server.close(); cap.stop(); paths.restore(); });
  app.start();
  const ws = fakeWs();
  app.wsHub._wss.clients.add(ws);
  app.wsHub._onConnect(ws, { crcUser: { sub: 'c', name: 'C' } });
  await sleep(50); // every answer is in before the mission: nothing but the load itself sends the points
  grpcClient.emit('mission-load', { airports: [], waypoints: [{ name: 'WEST1', lat: 36, lon: 34 }], drawings: [], bullseye: null });
  await until(() => app.theaterContext.theatre === 'Syria');
  const { published } = app.flight.pointIndex();
  assert.deepEqual(published.get('ALFA'), { lat: 36.72, lon: 33.45, boundary: false, navaid: null }, 'the route\'s fix');
  assert.deepEqual(ws.of('published-points').at(-1).points, [{ name: 'ALFA', lat: 36.72, lon: 33.45, boundary: false, navaid: null }, { name: 'QQAAA', lat: 38, lon: 36, boundary: false, navaid: null }]);
});
