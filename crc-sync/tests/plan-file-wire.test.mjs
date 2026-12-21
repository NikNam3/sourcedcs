import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

/* OPS files a stereo route (docs/wip/DES-STEREO.md §5): `efsp-plan-file` from a Position the facility file's `file` lists,
 * which the session holds; crc-sync builds the DD1801 from the SOT's record and files it, acked with the plan's id after
 * the SOT answers. The plan then posts like any other. The snapshot carries the offered routes, a change the delta. */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-file-wire-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_STORES_PATH: 'stores.json',
})) process.env[k] = path.join(tmpDir, v);

const { createEfsp } = await import('../src/efsp/index.js');
const { loadFacilities } = await import('../src/facility/load.js');
const { crew } = await import('./helpers/efsp-scenario.mjs');
const { stereoPlan } = await import('../src/flight-runtime/plans/file-stereo.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const KEMER1 = { route: 'DCT KEMER DCT DAN LTAG', departure: 'LTAG', destination: 'LTAG', altitude: { unit: 'F', value: '220' }, active: true };
const TARSU4 = { ...KEMER1, route: 'DCT TARSU DCT MUT', active: false };
const ROUTES = { state: 'OK', asOf: 't', value: [{ key: 'KEMER1', record: KEMER1 }, { key: 'TARSU4', record: TARSU4 }] };
const WALL = Date.UTC(2026, 11, 21, 18, 40);
const MISSION = Date.UTC(2026, 11, 21, 15, 30);

/** A sot-client: `routes` answers routes.stereo, every send answers `answer(body)`. */
function fakeSot({ routes = ROUTES, answer = () => ({ ok: true, seq: 1, result: { id: 7 } }) } = {}) {
  const sent = [];
  return {
    sent,
    get: async (domain, item) => (`${domain}.${item}` === 'routes.stereo' && routes ? routes : { state: 'NONE', reason: 'UNKNOWN_TOPIC' }),
    subscribe: (_t, { onState } = {}) => { if (onState) queueMicrotask(() => onState('live')); return { close() {} }; },
    send: async (domain, item, body, actor) => { sent.push([domain, item, body, actor]); return answer(body); },
  };
}

async function fresh(sotOpts, { staffed = { OPS: 'INCIRLIK', CD: 'INCIRLIK' }, withSot = true } = {}) {
  fs.rmSync(process.env.CRCSYNC_EFSP_STORES_PATH, { force: true });
  const { directory } = loadFacilities({ env: process.env });
  const frames = [];
  const sot = fakeSot(sotOpts);
  const efsp = createEfsp({ directory, env: process.env, clock: { now: () => MISSION }, wallClock: { now: () => WALL },
    sot: withSot ? sot : null, onFrames: (f) => frames.push(...f) });
  efsp.stereoRoutes.start(withSot ? sot : null);
  await settle();
  const c = crew(efsp, staffed);
  for (const m of Object.values(c)) m.session.user = { sub: `u-${m.session.who}`, name: `Name ${m.session.who}` };
  return { efsp, c, sot, frames };
}

function file(efsp, member, positionId, fields, clientMutationId = crypto.randomUUID()) {
  return efsp.answerWires.find(w => w.handles('efsp-plan-file')).handle(member.session, {
    version: 1, type: 'efsp-plan-file', clientMutationId, actingPositionId: positionId,
    callsign: 'VIPER11', aircraft: 'F16', stereo: 'KEMER1', ...fields,
  });
}

/** The ack, once answered, with its refusal's code and detail as `reason` and `detail` for short assertions. */
async function ackOf(answer) {
  const ack = await answer;
  return ack.refusal ? { ...ack, reason: ack.refusal.code, detail: ack.refusal.detail } : ack;
}

test('OPS files KEMER1: the DD1801 goes to the SOT, filed by the controller, acked with its id', async () => {
  const { efsp, c, sot } = await fresh();
  const ack = await ackOf(file(efsp, c.OPS, 'OPS', { aircraft: '2/F16' }));
  assert.equal(ack.type, 'efsp-plan-file-ack');
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(ack.planId, 7);
  const plan = stereoPlan(KEMER1, { callsign: 'VIPER11', aircraft: { count: 2, type: 'F16', wake: '' }, atMs: null,
    user: { sub: 'u-OPS', name: 'c-OPS' }, wallNow: WALL, missionNow: MISSION });
  assert.deepEqual(sot.sent, [['flight-plans', 'dd1801', { op: 'file', plan }, { sub: 'u-OPS', name: 'c-OPS' }]]);
});

test('a mission time hhmm is filed as its real instant', async () => {
  const { efsp, c, sot } = await fresh();
  await ackOf(file(efsp, c.OPS, 'OPS', { at: '1600' }));
  assert.equal(sot.sent[0][2].plan.depTime, '1910');
});

test('a Position the file list lacks may not file: MAY_NOT_FILE, nothing sent', async () => {
  const { efsp, c, sot } = await fresh();
  const ack = await ackOf(file(efsp, c.CD, 'CD'));
  assert.deepEqual([ack.ok, ack.reason], [false, 'MAY_NOT_FILE']);
  assert.deepEqual(sot.sent, []);
});

test('a Position the session does not hold or cover: NOT_HOLDING_POSITION', async () => {
  const { efsp, c, sot } = await fresh(undefined, { staffed: { GC: 'INCIRLIK' } });
  const ack = await ackOf(file(efsp, c.GC, 'OPS'));
  assert.deepEqual([ack.ok, ack.reason], [false, 'NOT_HOLDING_POSITION']);
  assert.deepEqual(sot.sent, []);
});

test('a controller covering a Position that may file (consolidation, nobody Primary there) files from it, as the strips let them act there', async () => {
  // OPS works no strips, so nobody covers it (facility/schema.js); a filing Position with strips can be covered.
  const shipped = JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-incirlik.json', import.meta.url), 'utf8'));
  const copy = path.join(process.env.CRCSYNC_EFSP_FACILITY_DIR, 'efsp-facility-incirlik.json');
  fs.mkdirSync(process.env.CRCSYNC_EFSP_FACILITY_DIR, { recursive: true });
  fs.writeFileSync(copy, JSON.stringify({ ...shipped, file: [...shipped.file, 'CD'] }));
  try {
    const { efsp, c, sot } = await fresh(undefined, { staffed: { GC: 'INCIRLIK' } });
    const ack = await ackOf(file(efsp, c.GC, 'CD'));
    assert.equal(ack.ok, true, JSON.stringify(ack));
    assert.equal(sot.sent.length, 1);
  } finally { fs.rmSync(copy); }
});

test('an unknown stereo is UNKNOWN_STEREO, an inactive one STEREO_INACTIVE, each named', async () => {
  const { efsp, c, sot } = await fresh();
  const unknown = await ackOf(file(efsp, c.OPS, 'OPS', { stereo: 'NOPE1' }));
  assert.deepEqual([unknown.reason, unknown.detail], ['UNKNOWN_STEREO', 'NOPE1']);
  const inactive = await ackOf(file(efsp, c.OPS, 'OPS', { stereo: 'TARSU4' }));
  assert.deepEqual([inactive.reason, inactive.detail], ['STEREO_INACTIVE', 'TARSU4']);
  assert.deepEqual(sot.sent, []);
});

test('no answer from the SOT for the routes, or no SOT: SOT_UNAVAILABLE', async () => {
  const none = await fresh({ routes: null });
  assert.equal((await ackOf(file(none.efsp, none.c.OPS, 'OPS'))).reason, 'SOT_UNAVAILABLE');
  const without = await fresh(undefined, { withSot: false });
  assert.equal((await ackOf(file(without.efsp, without.c.OPS, 'OPS'))).reason, 'SOT_UNAVAILABLE');
});

test('the SOT refuses (an open plan holds the callsign): its words come back', async () => {
  const { efsp, c } = await fresh({ answer: () => ({ ok: false, status: 409, error: 'An open flight plan (submitted) already exists for callsign VIPER11 (FPL-3). Delete it first.' }) });
  const ack = await ackOf(file(efsp, c.OPS, 'OPS'));
  assert.equal(ack.ok, false);
  assert.match(ack.detail, /already exists for callsign VIPER11/);
});

test('a callsign, aircraft or time that is not one is VALIDATION_ERROR, nothing sent', async () => {
  const { efsp, c, sot } = await fresh();
  for (const bad of [{ callsign: 'VIPER111' }, { callsign: 'VI PER' }, { aircraft: '2/' }, { aircraft: '' }, { at: '2460' }, { stereo: '' }]) {
    const ack = await ackOf(file(efsp, c.OPS, 'OPS', bad));
    assert.equal(ack.reason, 'VALIDATION_ERROR', JSON.stringify(bad));
  }
  assert.deepEqual(sot.sent, []);
});

test('the snapshot offers the active routes; a change of the routes sends the delta', async () => {
  const { efsp, frames } = await fresh();
  const offered = [{ name: 'KEMER1', route: 'DCT KEMER DCT DAN LTAG', departure: 'LTAG', destination: 'LTAG', altitude: { unit: 'F', value: '220' } }];
  assert.deepEqual(efsp.snapshotFor().stereoRoutes, offered);
  assert.deepEqual(frames.filter((f) => f.type === 'efsp-stereo-delta').at(-1), { version: 1, type: 'efsp-stereo-delta', stereoRoutes: offered });
});
