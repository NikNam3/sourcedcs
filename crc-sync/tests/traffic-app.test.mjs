// The overflights in the app (docs/adr/0194): createApp with a SOT that has the invented Centers and points of helpers/, no DCS,
// and clocks moved by hand. The tickers are driven by name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';
import { CENTERS, START, airspaceRecords, facilityFiles } from './helpers/centers-kit.mjs';
import { INSIDE, TRAFFIC_POINTS, seeded } from './helpers/traffic-kit.mjs';
import { fakeSot } from './helpers/fake-sot.mjs';
import { theatersAnswer } from './helpers/reference-answers.mjs';
import { until } from './helpers/wait.mjs';
import { withPaths } from './helpers/with-paths.mjs';

const require = createRequire(import.meta.url);
const { createApp } = require('../src/app.js');
const { createAutomation } = require('../src/automation/index.js');
const { createFakeAircraft } = require('./helpers/fake-dcs-aircraft.js');
const { fixAt } = require('../src/flight-runtime/track-geometry.js');

const TICKERS = ['traffic-fleet', 'flight-recheck', 'automation', 'traffic-new'];
const MINUTE = 60;
const ok = (value) => ({ state: 'OK', asOf: 'test', value });
const SOT_ANSWERS = Object.freeze({
  'theaters.all': theatersAnswer(), 'airspaces.all': ok(airspaceRecords()), 'bookings.airspace': ok([]),
  'points.published': ok(TRAFFIC_POINTS.map(({ name, ...record }) => ({ key: name, record: { ...record, source: 'TEST', cycle: '2026-12-22' } }))),
});

/** The app on the invented Centers. `dcs` is what DCS answers to an Eval, with the link up. `settings` is state/traffic.json, null none; without `sot` or `mission` it has none. */
async function trafficApp(t, { settings = null, dcs = null, sot = fakeSot('Syria', { answers: SOT_ANSWERS }), mission = true, seed = 1 } = {}) {
  const cap = crcLog.capture();
  const paths = withPaths('traffic-app-', { CRCSYNC_CONFIG_DIR: 'config-empty', CRCSYNC_TERRAIN_CACHE_DIR: 'terrain', CRCSYNC_MISSION_SESSION_PATH: 'session.json' },
    { stateDir: true, shippedConfig: true, extraEnv: { CRCSYNC_TEST_RESET: undefined, CRCSYNC_SOT_URL: undefined, SOT_KEY_CRC_SYNC: undefined,
      CRCSYNC_EFSP_FACILITY_DIR: undefined, CRCSYNC_TERRAIN_SHIPPED_DIR: '' } });
  const config = paths.file('config-empty');
  for (const f of fs.readdirSync(config).filter(f => f.startsWith('efsp-facility-'))) fs.rmSync(path.join(config, f));
  for (const c of facilityFiles()) fs.writeFileSync(path.join(config, `efsp-facility-${c.facility.toLowerCase().replace('_', '-')}.json`), JSON.stringify(c));
  if (settings) fs.writeFileSync(paths.file('traffic.json'), JSON.stringify(settings));
  const clock = { t: START, now() { return this.t; }, source: 'SOT' };
  const wallClock = { t: START, now() { return this.t; } };
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async (lua) => dcs?.evalLua(lua) ?? null, linkState: dcs ? 'connected' : 'disconnected' });
  const app = createApp({ grpcClient, srsClient: new EventEmitter(), sot, env: paths.env, clock, wallClock, random: seeded(seed) });
  app.start(); // the SOT's answers; its timers get no turn while a test drives the ticks
  t.after(() => { app.stop(); app.server.close(); cap.stop(); paths.restore(); });
  if (mission) {
    const loaded = { theatre: 'Syria', airports: [], waypoints: [], drawings: [], bullseye: { blue: null, red: null } };
    app.wsHub.setMissionData(loaded);
    app.theaterContext.setMission(loaded);
  }
  if (sot) await until(() => app.airspace.areas.state() === 'OK' || !mission);
  if (sot && mission) await until(() => app.theaterContext.transitionAltFt() !== null);

  const ticks = TICKERS.map(name => app.tickers.find(x => x.name === name));
  assert.ok(ticks.every(Boolean));
  const active = () => Object.values(app.flight.store.world().flights).filter(f => f.life.state === 'ACTIVE');
  const simulated = () => app.trackStore.getAll().filter(x => x.simulated);
  const altFt = (track) => track.alt / 0.3048;
  const inside = () => simulated().filter(x => app.flight.lookupsFor.areas.areaAt({ lat: x.lat, lon: x.lon, altFt: altFt(x) })[0]?.facilityId === INSIDE).length;

  /** `rounds` ticks of every ticker, `stepS` apart; `each(round)` after the fleet's. */
  function run(rounds, { stepS = 1, each = () => {} } = {}) {
    for (let i = 1; i <= rounds; i++) {
      clock.t += stepS * 1000;
      wallClock.t += stepS * 1000;
      ticks[0].tick();
      each(i);
      for (const x of ticks.slice(1)) x.tick();
    }
  }
  return { app, clock, grpcClient, active, simulated, inside, run, logged: (text) => cap.lines.filter(l => l.includes(text)) };
}

test('as shipped: no flight, no track, no strip', async (t) => {
  const k = await trafficApp(t);
  k.run(30 * MINUTE);
  assert.deepEqual([k.active().length, k.simulated().length, k.logged('no traffic').length], [0, 0, 0]);
});

test('with flights 6: after 40 minutes 5 to 7 inside, every strip held by a Center', async (t) => {
  const k = await trafficApp(t, { settings: { flights: 6, inside: INSIDE } });
  k.run(40 * MINUTE);
  assert.ok(k.inside() >= 5 && k.inside() <= 7, String(k.inside()));
  assert.ok(k.active().length >= k.inside());
  for (const f of k.active()) assert.ok(CENTERS.includes(f.facts.control.values.holder), f.callsign);
});

/** One second in which DCS moves and reports, then every ticker runs; `seen` are the units it reported before. */
async function dcsSecond(k, dcs, seen) {
  const now = dcs.step(1);
  for (const id of seen) if (!now.some(a => a.id === id)) { seen.delete(id); k.grpcClient.emit('gone', id); }
  for (const a of now) { seen.add(a.id); k.grpcClient.emit('unit', { ...a, category: 1, coalition: 1, player: null }); }
  k.run(1);
  await new Promise(setImmediate); // the Evals' answers
}

test('with a DCS: inside its map it flies them, one track a flight, and a unit it had before is never a target', async (t) => {
  const dcs = createFakeAircraft();
  const k = await trafficApp(t, { settings: { flights: 6, inside: INSIDE, dcsGroups: 'CRC' }, dcs });
  k.grpcClient.emit('unit', { id: 5, name: 'CRC-before-1', category: 1, coalition: 1, type: 'A_320', lat: 35, lon: 36, alt: 9000 });
  k.grpcClient.emit('unit', { id: 6, name: 'Pilot #1', category: 1, coalition: 1, type: 'F-16C_50', lat: 35, lon: 36, alt: 9000 });
  assert.deepEqual(k.app.trackStore.getAll().map(x => x.id), [6]);
  k.grpcClient.emit('gone', 6);

  const seen = new Set();
  let most = 0;
  for (let i = 0; i < 40 * MINUTE; i++) {
    await dcsSecond(k, dcs, seen);
    const newest = k.active().map(f => `sim:${f.id}`).find(id => !k.app.trackStore.get(id)) ?? null; // made after the fleet's tick
    most = Math.max(most, dcs.aircraft.size);
    const flights = k.active().map(f => `sim:${f.id}`).filter(id => id !== newest);
    assert.deepEqual(k.app.trackStore.getAll().map(x => x.id).filter(id => id !== newest).sort(), flights.sort(), `second ${i}`);
  }
  assert.deepEqual(dcs.asked[0], ['remove', 'CRC-before']);
  assert.ok(most >= 2, `${most} in DCS at once`);
  assert.ok(dcs.asked.length < 40 * 3, `${dcs.asked.length} orders in 40 minutes`);
  assert.deepEqual(k.logged('did not appear in DCS'), []);
});

test('no mission, no SOT, no points: none, and one log line', async (t) => {
  const settings = { flights: 6, inside: INSIDE };
  const { 'points.published': _points, ...noPoints } = SOT_ANSWERS;
  for (const without of [{ mission: false }, { sot: null }, { sot: fakeSot('Syria', { answers: noPoints }) }]) {
    await t.test(JSON.stringify(Object.keys(without)), async (u) => {
      const k = await trafficApp(u, { settings, ...without });
      k.run(10 * MINUTE);
      assert.deepEqual([k.active().length, k.simulated().length, k.logged('no traffic').length], [0, 0, 1]);
    });
  }
});

/** Humans who work as the automatic Center would, at the Positions they are signed on at. */
function humansOf({ app, clock }, commands) {
  const { flight, traffic } = app;
  return createAutomation({ whoWorks: (pos) => (traffic.whoWorks(pos) === 'HUMAN' ? 'AUTOMATIC' : 'NOBODY'), commands, lookupsFor: flight.lookupsFor,
    store: flight.store, pointOf: (name) => fixAt(flight.pointIndex(), name), areas: flight.lookupsFor.areas,
    lostS: () => null, clock, log: { warn() {} } });
}

test('flights shot down with a human are not counted, so new ones come; once the human is gone their strips go', async (t) => {
  const FLIGHTS = 3;
  const MID = 'CTR_MID';
  const dcs = createFakeAircraft();
  const k = await trafficApp(t, { settings: { flights: FLIGHTS, inside: INSIDE, dcsGroups: 'CRC' }, dcs });
  const { flight, efsp } = k.app;
  const signOn = (posns) => efsp.positionStoreFor(INSIDE).setSignedOnPositions('human', 'human', posns);
  signOn([MID]);
  const human = humansOf(k, { ...flight.commands });
  const [seen, lost] = [new Set(), new Set()];
  const strips = () => k.active().filter(f => lost.has(f.id));
  async function run(minutes, each = () => {}) {
    for (let i = 0; i < minutes * MINUTE; i++) { await dcsSecond(k, dcs, seen); human.tick(); each(); }
  }

  await run(90, () => {
    for (const f of k.active()) {
      const at = k.app.trackStore.get(`sim:${f.id}`);
      if (lost.size > FLIGHTS || lost.has(f.id) || f.facts.control.values.holder !== MID || !at || at.lon < 31.5 || !dcs.aircraft.has(`CRC-${f.id}`)) continue;
      lost.add(f.id);
      dcs.kill(`CRC-${f.id}`);
    }
  });
  assert.ok(lost.size > FLIGHTS, `${lost.size} shot down: more than may be in the sky`);
  await run(30);
  assert.deepEqual(strips().map(f => f.facts.control.values.holder), [...lost].map(() => MID), 'the human keeps them');
  assert.ok(k.inside() >= 1, 'and there is traffic');
  signOn([]);
  await run(2);
  assert.equal(strips().length, 0);
});

test('24 hours in fast motion, humans signing on and off at random', async (t) => {
  const k = await trafficApp(t, { settings: { flights: 6, inside: INSIDE }, seed: 3 });
  const { app } = k;
  const { commands, directory } = app.flight;
  const humans = humansOf(k, { ...commands });
  const acts = [];
  for (const kind of ['enter', 'answer', 'create', 'end']) {
    const real = commands[kind];
    commands[kind] = (c) => { acts.push([c.hat, app.traffic.whoWorks(c.hat)]); return real(c); };
  }
  const random = seeded(4);
  const signedOn = new Set();
  function toggle(pos) {
    signedOn.has(pos) ? signedOn.delete(pos) : signedOn.add(pos);
    app.efsp.positionStoreFor(directory.facilityOf(pos)).setSignedOnPositions(`user ${pos}`, `user ${pos}`, signedOn.has(pos) ? [pos] : []);
  }

  const STEP_S = 5;
  const since = new Map(); // flight id -> the minute it was first seen
  const counts = [];
  k.run(24 * 3600 / STEP_S, { stepS: STEP_S, each: (round) => {
    if (round % 6 === 0) humans.tick();
    if (round % (MINUTE / STEP_S) !== 0) return;
    const minute = round * STEP_S / MINUTE;
    for (const pos of CENTERS) if (random() < 1 / 45) toggle(pos);
    const flights = k.active();
    assert.deepEqual(flights.map(f => `sim:${f.id}`).sort(), k.simulated().map(x => x.id).sort(), `minute ${minute}: a strip for every aircraft`);
    for (const f of flights) {
      if (!since.has(f.id)) since.set(f.id, minute);
      const age = minute - since.get(f.id);
      assert.ok(age < 240, `${f.callsign} flies for ${age} minutes`);
      if (age > 1) assert.equal(f.bindings.track, `sim:${f.id}`, f.callsign);
    }
    if (minute > 60) counts.push(k.inside());
  } });
  assert.ok(acts.length > 0);
  assert.deepEqual(acts.filter(([, who]) => who !== 'AUTOMATIC'), [], 'no act on a human\'s Position');
  const near = counts.filter(n => n >= 4 && n <= 8).length / counts.length;
  assert.ok(near >= 0.95, `4 to 8 inside in ${Math.round(near * 100)} % of the minutes`);
});
