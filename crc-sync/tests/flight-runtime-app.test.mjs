// createApp runs the state model (STATE-MODEL-PLAN-S2 Task 14): the new facility files, the old Board's file refused
// (Review Focus 1), the snapshot's facilityTopology, an old-format facility copy refused, a flight-entry over a real /feed WebSocket, the flight-recheck
// ticker, the mission reset, and no CUT or REBUILT module of docs/wip/state-model-s2/cut-list.md in createApp's require closure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';
import crcLog from '../src/log.js';
import { until } from './helpers/wait.mjs';
import { withPaths } from './helpers/with-paths.mjs';

const require = createRequire(import.meta.url);
const { createApp } = require('../src/app.js');
const auth = require('../src/auth.js');
const { WIRE_PROTOCOL } = require('../src/wire-protocol.js');

const SRC = path.join(import.meta.dirname, '../src');
const CUT_LIST = path.join(import.meta.dirname, '../../docs/wip/state-model-s2/cut-list.md');

/** A temp dir: the shipped config/ copied to config-empty, the state dir the dir itself, no SOT, no test hooks. */
function appPaths() {
  return withPaths('flight-app-', { CRCSYNC_CONFIG_DIR: 'config-empty', CRCSYNC_TERRAIN_CACHE_DIR: 'terrain',
    CRCSYNC_MISSION_SESSION_PATH: 'session.json' }, { stateDir: true, shippedConfig: true,
    extraEnv: { CRCSYNC_TEST_RESET: undefined, CRCSYNC_SOT_URL: undefined, SOT_KEY_CRC_SYNC: undefined,
      CRCSYNC_EFSP_FACILITY_DIR: undefined, CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: undefined, CRCSYNC_TERRAIN_SHIPPED_DIR: '' } });
}

function fakes() {
  const grpcClient = Object.assign(new EventEmitter(), { getWeather: () => ({}), evalLua: async () => null });
  return { grpcClient, srsClient: new EventEmitter() };
}

function quiet(t) { const cap = crcLog.capture(); t.after(() => cap.stop()); }

test('createApp starts on the new facility files', (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const app = createApp({ ...fakes(), sot: null, env: p.env });
  const { directory } = app.flight;
  assert.deepStrictEqual(directory.facilityIds(), ['INCIRLIK', 'ANKARA', 'NICOSIA', 'ERCAN', 'ATHENS', 'DAMASCUS', 'BEIRUT', 'TELAVIV', 'AMMAN', 'BAGHDAD', 'KONYA', 'FACSFAC', 'CARRIER']);
  assert.ok(app.flight.store.world().places['LTAG/05'], 'the runway ends are places');
  assert.equal(app.flight.store.world().places['LTAG/05'].facts.releaseSwitch.state, 'AUTO');
  assert.ok(app.flight.store.world().places['CVN72/CAT1'], 'the ship\'s catapults too');
  assert.ok(!fs.existsSync(path.join(p.dir, 'config-empty', 'efsp-facility-tactical.json')), 'tactical is not shipped (H204)');
  // the kept stores persist in efsp-stores.json; nothing writes the old Board's file
  app.efsp.persist();
  assert.ok(fs.existsSync(path.join(p.dir, 'efsp-stores.json')));
  assert.ok(!fs.existsSync(path.join(p.dir, 'efsp-board.json')));
});

test('the efsp-snapshot carries facilityTopology built from the new directory', (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const app = createApp({ ...fakes(), sot: null, env: p.env });
  const { directory } = app.flight;
  const topo = app.efsp.snapshotFor().facilityTopology;
  assert.deepStrictEqual(topo.map(e => e.facilityId), directory.facilityIds());
  assert.ok(topo[0].displayOrder < topo[1].displayOrder);
  for (const e of topo) {
    assert.deepStrictEqual(e.positions.map(x => x.positionId), directory.positionsOf(e.facilityId));
    for (const x of e.positions) {
      assert.equal(x.role, directory.roleOf(x.positionId));
      assert.deepStrictEqual(x.receives, [], 'no Strip HANDOFF in the state model');
      assert.deepStrictEqual(e.consolidation[x.positionId] ?? [], directory.consolidationOf(x.positionId));
    }
  }
  assert.ok(Object.keys(topo[0].consolidation).length > 0, 'the shipped Incirlik file consolidates');
});

test('old board refused', (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const board = path.join(p.dir, 'efsp-board.json');
  fs.writeFileSync(board, '{"boards":{}}');
  assert.throws(() => createApp({ ...fakes(), sot: null, env: p.env }),
    { message: 'state/efsp-board.json is the old model\'s (ADR 0177): run tools/split-board.js, then delete it' });
  assert.equal(fs.readFileSync(board, 'utf8'), '{"boards":{}}', 'nothing is written over it');
  assert.ok(!fs.existsSync(path.join(p.dir, 'flight-world.json')));
  assert.ok(!fs.existsSync(path.join(p.dir, 'efsp-stores.json')));
  // the old override's file is named as it is found (end review R3b M6)
  fs.rmSync(board);
  const elsewhere = path.join(p.dir, 'old-board.json');
  fs.writeFileSync(elsewhere, '{}');
  assert.throws(() => createApp({ ...fakes(), sot: null, env: { ...p.env, CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: elsewhere } }),
    { message: `${elsewhere} (CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH) is the old model's (ADR 0177): run tools/split-board.js, then delete it` });
});

test('the upgrade walk: an old Board through split-board, then createApp (end review R3b I1, M1; R4 I2)', (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const { split } = require('../tools/split-board.js');
  const board = path.join(p.dir, 'efsp-board.json');
  fs.writeFileSync(board, JSON.stringify({ persistedWallAt: 1, boards: {}, flightData: { codes: [], recentlyReleased: [] },
    airspaces: { byTheater: {}, seeded: {} },
    runwayStatuses: [{ facilityId: 'INCIRLIK', runways: [{ runwayId: '05/23', status: 'CLOSED' }] }],
    releases: { modes: { 'LTAG/05': 'ON_REQ' }, requests: [] } }));
  split(p.dir, p.env);
  fs.renameSync(board, `${board}.pre-0177`);
  const app = createApp({ ...fakes(), sot: null, env: p.env });
  const places = app.flight.store.world().places;
  assert.equal(places['LTAG/05-23'].facts.runwayStatus.state, 'CLOSED', 'a closed runway stays closed');
  assert.equal(places['LTAG/05'].facts.releaseSwitch.state, 'REQUIRED');
});

test('an old-format facility copy in the state dir stops start-up', (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const file = path.join(p.dir, 'efsp-facility-incirlik.json');
  fs.writeFileSync(file, JSON.stringify({ facility: 'INCIRLIK', displayOrder: 0, bays: {} }));
  assert.throws(() => createApp({ ...fakes(), sot: null, env: p.env }),
    (e) => e.name === 'FacilityFileError' && e.file === file && /^bays: old facility format \(ADR 0177\)/.test(e.reason));
});

test('a flight-entry over a real WebSocket gets its ack and delta', async (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const app = createApp({ ...fakes(), sot: null, env: p.env });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  app.start();
  t.after(() => { app.stop(); app.server.close(); });

  const ticket = auth.mintTicket({ name: 'Controller One' });
  const ws = new WebSocket(`ws://127.0.0.1:${app.server.address().port}/feed?ticket=${ticket}&protocol=${WIRE_PROTOCOL}&client=test`);
  t.after(() => ws.close());
  const frames = [];
  ws.on('message', (d) => frames.push(JSON.parse(d.toString())));
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  await until(() => frames.some(f => f.type === 'flight-snapshot') && frames.some(f => f.type === 'efsp-snapshot'));
  const send = (msg) => ws.send(JSON.stringify({ version: 1, ...msg }));
  const after = (n, pred) => until(() => frames.slice(n).some(pred)).then(() => frames.slice(n).find(pred));

  let n = frames.length;
  send({ type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['CD', 'GC'] });
  const signed = await after(n, f => f.type === 'efsp-positions-ack');
  assert.deepStrictEqual(signed.signedOn, ['CD', 'GC']);

  n = frames.length;
  send({ type: 'flight-create', clientMutationId: 'c1', hat: 'CD', callsign: 'VIPER11', rules: 'IFR', airborne: false });
  const made = await after(n, f => f.type === 'flight-ack' && f.clientMutationId === 'c1');
  assert.equal(made.ok, true, JSON.stringify(made));
  const created = await after(n, f => f.type === 'flight-delta' && f.records.updated.some(r => r.callsign === 'VIPER11'));
  const flight = created.records.updated.find(r => r.callsign === 'VIPER11');

  n = frames.length;
  send({ type: 'flight-entry', clientMutationId: 'e1', hat: 'CD', subjectId: flight.id, text: '120',
    basedOn: { facts: { vertical: flight.facts.vertical.version }, relations: {} } });
  const ack = await after(n, f => f.type === 'flight-ack' && f.clientMutationId === 'e1');
  assert.equal(ack.ok, true, JSON.stringify(ack));
  const delta = await after(n, f => f.type === 'flight-delta' && f.records.updated.some(r => r.id === flight.id));
  const i = frames.indexOf(ack);
  assert.ok(i < frames.indexOf(delta), 'the ack before the delta (Q41)');
  const rec = delta.records.updated.find(r => r.id === flight.id);
  assert.deepStrictEqual([rec.facts.vertical.state, rec.facts.vertical.values.alt], ['ASSIGNED', 120]);

  n = frames.length;
  await after(n, f => f.type === 'efsp-heartbeat');
  const beat = frames.slice(n).find(f => f.type === 'efsp-heartbeat');
  assert.equal(beat.flightSeq, app.flight.store.seq);
  assert.equal(beat.flightEpoch, app.flight.store.epoch);
});

test('the ticker list has flight-recheck, and the PAR\'s at its sample rate (ADR 0190)', (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const app = createApp({ ...fakes(), sot: null, env: p.env });
  const names = app.tickers.map(x => [x.name, x.periodMs]);
  assert.ok(names.some(([n, ms]) => n === 'flight-recheck' && ms === 1000), JSON.stringify(names));
  assert.ok(names.some(([n, ms]) => n === 'par' && ms === 500), JSON.stringify(names));
  for (const gone of ['plan-post', 'correlation', 'handoff-control', 'carrier', 'tofi-regime', 'efsp-metrics', 'efsp-archiver']) {
    assert.ok(!names.some(([n]) => n === gone), `${gone} is no longer a ticker`);
  }
});

test('a mission reset by the SOT archives the flight world and names the new mission (S6)', (t) => {
  quiet(t);
  const p = appPaths();
  t.after(() => p.restore());
  const app = createApp({ ...fakes(), sot: null, env: p.env });
  const mission = (id, reset) => ({ state: 'OK', asOf: 'test', value: { id, reason: 'NEW_MISSION', theater: 'Syria', fingerprint: id, startedZuluMs: 0, reset } });
  app.missionSession.apply(mission('m1', 'NO'));
  const epoch = app.flight.store.epoch;
  app.missionSession.apply(mission('m2', 'NO'));
  assert.equal(app.flight.store.epoch, epoch, 'a new session without a reset keeps the flights');
  app.missionSession.apply(mission('m2', 'YES'));
  assert.equal(app.flight.store.missionId, 'm2');
  assert.notEqual(app.flight.store.epoch, epoch, 'one new sync epoch');
});

/** The files of src/ createApp requires, directly or through another module (relative requires only). */
function requireClosure(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
    for (const m of text.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const base = path.resolve(path.dirname(file), m[1]);
      const hit = [base, `${base}.js`, path.join(base, 'index.js')].find(c => fs.existsSync(c) && fs.statSync(c).isFile());
      if (hit) stack.push(hit);
    }
  }
  return [...seen].map(f => path.relative(SRC, f).split(path.sep).join('/'));
}

/** The CUT and REBUILT files of the cut list, as paths under src/ (`board/ops/*` names a folder). */
function retired() {
  const out = [];
  for (const line of fs.readFileSync(CUT_LIST, 'utf8').split('\n')) {
    const m = /^\| `([^`]+)` \| (CUT|REBUILT)/.exec(line);
    if (!m) continue;
    const name = m[1].replace(/ \(.*$/, '');
    out.push(name.startsWith('app/') || name.startsWith('efsp/') ? name : `efsp/${name}`);
  }
  return out;
}

test('createApp requires no CUT or REBUILT module of the cut list', () => {
  const closure = requireClosure(path.join(SRC, 'app.js'));
  const bad = retired();
  const found = closure.filter(f => bad.some(b => (b.endsWith('/*.js') ? f.startsWith(b.slice(0, -4)) : f === b)));
  assert.ok(bad.length > 100, `the cut list names ${bad.length} retired files`);
  assert.deepStrictEqual(found, []);
  for (const gone of ['surveillance/par-monitor.js', 'surveillance/par.js', 'surveillance/par-tuning.js']) assert.ok(!closure.includes(gone), `${gone} is not required`);
  for (const kept of ['par/sampler.js', 'par/wire.js', 'app/par-wiring.js']) assert.ok(closure.includes(kept), `${kept} is required (ADR 0190)`);
});
