// The server under test: the real createApp on a throwaway state directory, with a fake SOT, a DCS and an SRS that are only
// event emitters, the invented Centers of the tests' centers-kit.mjs and the shipped Incirlik inside them.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { airspaceRecords, facilityFiles } from '../../tests/helpers/centers-kit.mjs';
import { INSIDE, TRAFFIC_POINTS } from '../../tests/helpers/traffic-kit.mjs';
import { fakeSot } from '../../tests/helpers/fake-sot.mjs';
import { airfieldsAnswer, theatersAnswer } from '../../tests/helpers/reference-answers.mjs';
import { cpuMs } from './clock.mjs';

const require = createRequire(import.meta.url);
const { createApp } = require('../../src/app.js');
const log = require('../../src/log.js');

const ROOT = path.join(import.meta.dirname, '../..');
const INCIRLIK = 'efsp-facility-incirlik.json';
const INCIRLIK_AREAS = ['LTAG-CZ', 'LTAG-RAPCON'];
const ok = (value) => ({ state: 'OK', asOf: 'soak', value });

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function writeConfig(dir) {
  const config = path.join(dir, 'config');
  fs.mkdirSync(config);
  for (const f of fs.readdirSync(path.join(ROOT, 'config'))) {
    if (f.endsWith('.json') && !f.startsWith('efsp-facility-')) fs.copyFileSync(path.join(ROOT, 'config', f), path.join(config, f));
  }
  const files = [...facilityFiles(), { ...readJson(path.join(ROOT, 'config', INCIRLIK)), displayOrder: 100, planFields: [] }]; // no filed plans in the soak
  for (const f of files) fs.writeFileSync(path.join(config, `efsp-facility-${f.facility.toLowerCase().replace('_', '-')}.json`), JSON.stringify(f));
}

/** The Centers' airspace with Incirlik's two areas cut out of it. */
function areas() {
  const incirlik = readJson(path.join(ROOT, '../sot/tools/airspaces-shipped.json')).filter(a => INCIRLIK_AREAS.includes(a.airspaceId))
    .map(record => ({ key: `${record.theater}/${record.airspaceId}`, version: 1, record }));
  return [...airspaceRecords().map(a => ({ ...a, record: { ...a.record, excludes: INCIRLIK_AREAS } })), ...incirlik];
}

function createSot() {
  const answers = {
    'theaters.all': theatersAnswer(), 'airfields.all': airfieldsAnswer(['Syria']), 'airspaces.all': ok(areas()),
    'bookings.airspace': ok([]), 'flight-plans.dd1801': ok([]), 'frequencies.all': ok([]),
    'points.published': ok(TRAFFIC_POINTS.map(({ name, ...record }) => ({ key: name, record: { ...record, source: 'SOAK', cycle: '2026-12-22' } }))),
  };
  const still = fakeSot('Syria', { answers });
  const time = () => ok({ zuluMs: Date.now(), theater: 'Syria', state: 'RUNNING' });
  return { ...still, get: async (domain, item) => (`${domain}.${item}` === 'sim.time' ? time() : still.get(domain, item)),
    send: async () => ({ ok: true, result: {} }) };
}

const MISSION = { theatre: 'Syria', waypoints: [], drawings: [], bullseye: { blue: null, red: null },
  airports: [{ name: 'Incirlik', displayName: 'Incirlik', category: 1, coalition: 3, lat: 37.0, lon: 35.42, alt: 70 }] };

/** Every ticker's run in processor time, by name: `[ms]` since the last take(). */
function createTimings() {
  let runs = new Map();
  return {
    timed(name, fn) {
      const from = cpuMs();
      try { return fn(); } finally {
        if (!runs.has(name)) runs.set(name, []);
        runs.get(name).push(cpuMs() - from);
      }
    },
    take() { const out = runs; runs = new Map(); return out; },
  };
}

/** @param {{ flights: number, random: () => number }} d `flights`: about how many overflights at once */
export function createWorld({ flights, random }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-soak-'));
  writeConfig(dir);
  fs.writeFileSync(path.join(dir, 'traffic.json'), JSON.stringify({ flights, inside: INSIDE }));
  const env = { ...process.env, CRCSYNC_STATE_DIR: dir, CRCSYNC_CONFIG_DIR: path.join(dir, 'config'),
    CRCSYNC_TERRAIN_CACHE_DIR: path.join(dir, 'terrain'), CRCSYNC_TERRAIN_SHIPPED_DIR: '',
    CRCSYNC_MISSION_SESSION_PATH: path.join(dir, 'mission-session.json') };
  for (const key of ['CRCSYNC_TEST_RESET', 'CRCSYNC_SOT_URL', 'SOT_KEY_CRC_SYNC', 'CRCSYNC_EFSP_FACILITY_DIR', 'CRCSYNC_PIPER_URL']) delete env[key];

  const timings = createTimings();
  const logged = new Map(); // `LEVEL name: message` -> { count, first }
  const squawks = new Map(); // player -> code
  const dcs = Object.assign(new EventEmitter(), { getWeather: () => ({ pressurePa: 101325, tempK: 288.15 }), evalLua: async () => null, linkState: 'connected' });
  const srs = Object.assign(new EventEmitter(), {
    getTransponder: (player) => (squawks.has(player) ? { squawk: Number(squawks.get(player)), squawkStatus: 1, mode4: true } : null),
  });
  const w = { dir, dcs, squawks, timings, logged, app: null };

  function note(rec) {
    const key = `${rec.level.toUpperCase()} ${rec.name}: ${rec.message}`;
    const seen = logged.get(key);
    if (seen) seen.count += 1; else logged.set(key, { count: 1, first: rec.line });
  }

  w.start = () => {
    w.app = createApp({ env, grpcClient: dcs, srsClient: srs, sot: createSot(), random });
    log.configure({ level: 'warn', sink: note });
    for (const t of w.app.tickers) { const { tick } = t; t.tick = () => timings.timed(t.name, tick); }
    const { _tickAll } = w.app.wsHub;
    w.app.wsHub._tickAll = function tickAll() { return timings.timed('hub-feed', () => _tickAll.call(this)); };
    w.app.start();
    dcs.emit('mission-load', structuredClone(MISSION));
  };
  w.stop = () => { w.app.stop(); w.app.server.close(); };
  w.remove = () => fs.rmSync(dir, { recursive: true, force: true });
  w.file = (name) => path.join(dir, name);
  w.sizeOf = (name) => { try { return fs.statSync(path.join(dir, name)).size; } catch { return 0; } };
  return w;
}
