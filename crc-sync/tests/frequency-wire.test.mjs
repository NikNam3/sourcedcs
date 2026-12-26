import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

/* The frequency ops are SOT changes (docs/wip/DES-SSOT-P05-FREQ.md §5.3, docs/adr/0171), on their own request/answer wire
 * (src/frequencies/frequency-wire.js): crc-sync checks the gate, the key's owner, the SFA rules (§5.2a) and a
 * Position's own service on a remove, sends the change with the controller as the actor, and acks with the SOT's answer.
 * The ack carries no row: the delta follows the re-read. */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'frequency-wire-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_STORES_PATH: 'stores.json',
})) process.env[k] = path.join(tmpDir, v);

const { createEfsp } = await import('../src/efsp/index.js');
const { loadFacilities } = await import('../src/facility/load.js');
const { crew } = await import('./helpers/efsp-scenario.mjs');
const { giveFrequencies } = await import('./helpers/frequency-answer.mjs');

/** The kept stores on the shipped facility files (STATE-MODEL-PLAN-S2 Task 14), one controller per Position. */
function freshEfsp(_create, staffed, opts = {}) {
  fs.rmSync(process.env.CRCSYNC_EFSP_STORES_PATH, { force: true });
  const { directory } = loadFacilities({ env: process.env });
  const efsp = createEfsp({ directory, env: process.env, ...opts });
  giveFrequencies(efsp);
  return { efsp, c: crew(efsp, staffed) };
}

const STAFFED = { GC: 'INCIRLIK', AP: 'INCIRLIK', LTAA15L: 'ANKARA' };

/** A sot-client that follows nothing and answers each send with `answer(body)` (a value, a promise, or a throw). */
function fakeSot(answer = () => ({ ok: true, seq: 1 })) {
  const sent = [];
  return {
    sent,
    get: () => new Promise(() => {}),
    subscribe: () => ({ close() {} }),
    send: async (domain, item, body, actor) => { sent.push([domain, item, body, actor]); return answer(body); },
  };
}

function fresh(answer) {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED, { currentTheater: () => 'Test' });
  const sot = fakeSot(answer);
  efsp.serviceFrequencies.start(sot);
  return { efsp, c, sot };
}

const wireOf = (efsp) => efsp.answerWires.find(w => w.handles('efsp-frequency-mutation'));

/** The promise of one op's ack. */
function freqOp(efsp, member, positionId, op, clientMutationId = crypto.randomUUID()) {
  return wireOf(efsp).handle(member.session, {
    version: 1, type: 'efsp-frequency-mutation', clientMutationId, facilityId: member.facilityId, actingPositionId: positionId, op,
  });
}

/** `{ ack }` once the op is answered. */
async function settled(answer) {
  return { ack: await answer };
}

const code = (ack) => ack.refusal && ack.refusal.code;
const detail = (ack) => ack.refusal && ack.refusal.detail;

test('Set sends put with expect present and acks ok when the SOT answers', async () => {
  const { efsp, c, sot } = fresh();
  const out = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 }));
  assert.deepEqual(sot.sent, [['frequencies', 'all', { op: 'put', key: 'LTAG/GND', record: { mhz: 276 }, expect: 'present' }, { sub: 'c-GC', name: 'c-GC' }]]);
  assert.equal(out.ack.type, 'efsp-frequency-ack');
  assert.equal(out.ack.ok, true);
  assert.equal(out.ack.key, 'LTAG/GND');
  assert.equal('row' in out.ack, false, 'no row: the delta follows the re-read');
});

test('Add puts expect absent and Remove deletes', async () => {
  const { efsp, c, sot } = fresh();
  await settled(freqOp(efsp, c.GC, 'GC', { kind: 'AddFrequency', key: 'LTAG/GND2', mhz: 277 }));
  await settled(freqOp(efsp, c.GC, 'GC', { kind: 'RemoveFrequency', key: 'LTAG/GND2' }));
  assert.deepEqual(sot.sent.map(s => s[2]), [
    { op: 'put', key: 'LTAG/GND2', record: { mhz: 277 }, expect: 'absent' },
    { op: 'delete', key: 'LTAG/GND2' },
  ]);
});

test('Add on an existing key acks VALIDATION_ERROR Frequency already exists', async () => {
  const { efsp, c } = fresh(() => ({ ok: false, status: 409, error: 'Frequency already exists' }));
  const out = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'AddFrequency', key: 'LTAG/GND', mhz: 276 }));
  assert.equal(out.ack.ok, false);
  assert.equal(code(out.ack), 'VALIDATION_ERROR');
  assert.equal(detail(out.ack), 'Frequency already exists');
});

test('a 400 is VALIDATION_ERROR with the SOT\'s detail, a 404 NOT_FOUND', async () => {
  const answers = [
    { ok: false, status: 400, error: 'invalid body', detail: '118.01 MHz is not a channel' },
    { ok: false, status: 404, error: 'Frequency not found' },
  ];
  const { efsp, c } = fresh(() => answers.shift());
  const bad = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 118.01 }));
  assert.deepEqual([code(bad.ack), detail(bad.ack)], ['VALIDATION_ERROR', '118.01 MHz is not a channel']);
  const gone = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'RemoveFrequency', key: 'LTAG/NOPE' }));
  assert.deepEqual([code(gone.ack), detail(gone.ack)], ['NOT_FOUND', 'Frequency not found']);
});

test('an owner outside the Facility is FACILITY_MISMATCH and sends nothing', async () => {
  const { efsp, c, sot } = fresh();
  const cmid = crypto.randomUUID();
  const out = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'SetFrequency', key: 'LTAA/CTR', mhz: 254.6 }, cmid));
  assert.equal(code(out.ack), 'FACILITY_MISMATCH');
  assert.match(detail(out.ack), /LTAA/);
  assert.deepEqual(sot.sent, []);
});

test('an ATIS key is set, added and removed as any other; a VHF ATIS outside the VHF band is refused before the SOT', async () => {
  const { efsp, c, sot } = fresh();
  for (const op of [
    { kind: 'SetFrequency', key: 'LTAG/ATIS', mhz: 251 },
    { kind: 'AddFrequency', key: 'LTAG/ATIS-VHF', mhz: 121.5 },
    { kind: 'RemoveFrequency', key: 'LTAG/ATIS-VHF' },
  ]) assert.equal((await settled(freqOp(efsp, c.GC, 'GC', op))).ack.ok, true, JSON.stringify(op));
  assert.deepEqual(sot.sent.map(s => s[2]), [
    { op: 'put', key: 'LTAG/ATIS', record: { mhz: 251 }, expect: 'present' },
    { op: 'put', key: 'LTAG/ATIS-VHF', record: { mhz: 121.5 }, expect: 'absent' },
    { op: 'delete', key: 'LTAG/ATIS-VHF' },
  ]);
  for (const kind of ['SetFrequency', 'AddFrequency']) {
    const { ack } = await settled(freqOp(efsp, c.GC, 'GC', { kind, key: 'LTAG/ATIS-VHF', mhz: 251 }));
    assert.equal(code(ack), 'VALIDATION_ERROR');
    assert.match(detail(ack), /251 MHz is not in the VHF band/);
  }
  assert.equal(sot.sent.length, 3);
});

test('Remove of a service a Position works is VALIDATION_ERROR before the SOT; change it instead', async () => {
  const { efsp, c, sot } = fresh();
  const out = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'RemoveFrequency', key: 'LTAG/GND' }));
  assert.equal(code(out.ack), 'VALIDATION_ERROR');
  assert.match(detail(out.ack), /^LTAG\/GND is worked by \S*GC\S*.*: only a service no Position works is removed; change its frequency instead$/);
  assert.deepEqual(sot.sent, []);
});

test('an unreachable SOT is SOT_UNAVAILABLE, and the own change is dropped', async () => {
  for (const answer of [() => ({ ok: false, status: 0, error: 'unreachable' }), () => ({ ok: false, error: 'unreachable' }), () => { throw new Error('boom'); }, () => ({ ok: false, status: 503, error: 'NOT_CONFIGURED' })]) {
    const { efsp, c } = fresh(answer);
    const noted = [];
    const dropped = [];
    const sf = efsp.serviceFrequencies;
    const note = sf.noteOwnChange; const drop = sf.dropOwnChange;
    sf.noteOwnChange = (k) => { noted.push(k); note(k); };
    sf.dropOwnChange = (k) => { dropped.push(k); drop(k); };
    const out = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 }));
    assert.equal(out.ack.ok, false);
    assert.equal(code(out.ack), 'SOT_UNAVAILABLE');
    assert.deepEqual([noted, dropped], [['LTAG/GND'], ['LTAG/GND']]);
  }
});

test('with no SOT client every op is SOT_UNAVAILABLE', async () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED, { currentTheater: () => 'Test' });
  const out = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 }));
  assert.equal(code(out.ack), 'SOT_UNAVAILABLE');
});

test('an own change that the SOT took is not dropped', async () => {
  const { efsp, c } = fresh();
  const dropped = [];
  efsp.serviceFrequencies.dropOwnChange = (k) => dropped.push(k);
  await settled(freqOp(efsp, c.GC, 'GC', { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 }));
  assert.deepEqual(dropped, []);
});

test('SFA add sends LTAG/SFA-6', async () => {
  const { efsp, c, sot } = fresh();
  const out = await settled(freqOp(efsp, c.AP, 'AP', { kind: 'AddFrequency', sfa: true, mhz: 240.1 }));
  assert.equal(out.ack.ok, true);
  assert.equal(out.ack.key, 'LTAG/SFA-6');
  assert.deepEqual(sot.sent.map(s => s[2]), [{ op: 'put', key: 'LTAG/SFA-6', record: { mhz: 240.1 }, expect: 'absent' }]);
});

test('the SFA rules refuse before the send', async () => {
  const { efsp, c, sot } = fresh();
  const vhf = await settled(freqOp(efsp, c.AP, 'AP', { kind: 'AddFrequency', sfa: true, mhz: 124.1 }));
  assert.equal(code(vhf.ack), 'VALIDATION_ERROR');
  const twice = await settled(freqOp(efsp, c.AP, 'AP', { kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 232.1 }));
  assert.match(detail(twice.ack), /already the SFA pool's freq-1/);
  const initial = await settled(freqOp(efsp, c.AP, 'AP', { kind: 'RemoveFrequency', key: 'LTAG/SFA-1' }));
  assert.match(detail(initial.ack), /only a SPARE is removed/);
  assert.deepEqual(sot.sent, []);
});

test('an SFA add on a Facility with no single frequency approach is NOT_FOUND', async () => {
  const { efsp, c, sot } = fresh();
  const out = await settled(freqOp(efsp, c.LTAA15L, 'LTAA15L', { kind: 'AddFrequency', sfa: true, mhz: 240.1 }));
  assert.deepEqual([code(out.ack), detail(out.ack)], ['NOT_FOUND', 'ANKARA has no single frequency approach']);
  assert.deepEqual(sot.sent, []);
});

test('ResetFrequency is VALIDATION_ERROR', async () => {
  const { efsp, c, sot } = fresh();
  for (const op of [
    { kind: 'ResetFrequency', key: 'LTAG/GND' },
    { kind: 'SetFrequency', positionId: 'GC', label: 'GND', mhz: 276 },
    { kind: 'SetFrequency', rackId: 'freq-2', mhz: 233.2 },
  ]) {
    const out = await settled(freqOp(efsp, c.GC, 'GC', op));
    assert.deepEqual([code(out.ack), detail(out.ack)], ['VALIDATION_ERROR', 'unknown frequency op'], JSON.stringify(op));
  }
  assert.deepEqual(sot.sent, []);
});

test('a replayed clientMutationId while pending gets the same ack and sends once', async () => {
  let release;
  const { efsp, c, sot } = fresh(() => new Promise((resolve) => { release = resolve; }));
  const cmid = crypto.randomUUID();
  const op = { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 };
  const first = freqOp(efsp, c.GC, 'GC', op, cmid);
  await new Promise(setImmediate);
  const replay = freqOp(efsp, c.GC, 'GC', op, cmid);
  release({ ok: false, status: 409, error: 'Frequency already exists' });
  const [a, b] = await Promise.all([first, replay]);
  assert.deepEqual(b, a);
  assert.equal(code(a), 'VALIDATION_ERROR');
  // Settled: a later replay answers from the cache.
  assert.deepEqual(await freqOp(efsp, c.GC, 'GC', op, cmid), a);
  assert.equal(sot.sent.length, 1);
});

test('a Position the session does not work is refused before the SOT', async () => {
  const { efsp, sot } = fresh();
  const ack = await wireOf(efsp).handle({ controllerId: 'nobody' }, { version: 1, type: 'efsp-frequency-mutation', clientMutationId: 'x1', actingPositionId: 'GC', op: { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 } });
  assert.equal(code(ack), 'NOT_HOLDING_POSITION');
  assert.deepEqual(sot.sent, []);
});

test('a throw inside the change still acks with the op\'s key, and is not remembered', async () => {
  const { efsp, c, sot } = fresh();
  efsp.serviceFrequencies.noteOwnChange = () => { throw new Error('boom'); };
  const crcLog = (await import('../src/log.js')).default;
  const cap = crcLog.capture();
  let out;
  try { out = await settled(freqOp(efsp, c.GC, 'GC', { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 })); } finally { cap.stop(); }
  assert.deepEqual([out.ack.ok, code(out.ack), out.ack.key], [false, 'INTERNAL_ERROR', 'LTAG/GND']);
  assert.deepEqual(sot.sent, []);
});
