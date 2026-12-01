import { test } from 'node:test';
import assert from 'node:assert/strict';
import AtisStore from '../src/atis-store.js';
import { createAtisTransmitHandler } from '../src/atis-transmit.js';

// docs/adr/0158 §5: POST /api/atis-transmit on one or two frequencies, one SRS Transmit each, ownership per frequency.
// The frequencies are the airport's ATIS records (<ICAO>/ATIS, <ICAO>/ATIS-VHF; docs/wip/DES-SSOT-P05-FREQ.md §5.4),
// never the request's.

const UHF = 251000000;
const VHF = 121500000;

/** A grpc-client stand-in: each transmitAtis returns a call whose promise the test settles by hand. */
function fakeGrpc() {
  const sent = [];
  return {
    sent,
    transmitAtis(opts) {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      const call = { cancelled: false, cancel() { this.cancelled = true; } };
      sent.push({ opts, call, resolve, reject });
      return { call, promise };
    },
  };
}

function fakeRes() {
  let done;
  const settled = new Promise(r => { done = r; });
  const res = {
    statusCode: 200, body: undefined, settled,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; done(); return this; },
  };
  return res;
}

/** The records' frequencies by airport, MHz (atis-frequencies.js's mhzOf); a test changes them in place. */
function setup(records = { LTAG: { uhf: 251, vhf: 121.5 }, OTHR: { uhf: 243, vhf: null } }, log = { warn() {} }) {
  const atisStore = new AtisStore();
  const grpc = fakeGrpc();
  const broadcasts = [];
  const wsHub = { setAtisActive: (l) => broadcasts.push(l) };
  const atisFrequencies = { mhzOf: (icao) => records[icao] || { uhf: null, vhf: null } };
  const handler = createAtisTransmitHandler({ atisStore, grpcClient: grpc, wsHub, atisFrequencies, log });
  const post = (body) => { const res = fakeRes(); handler({ body }, res); return res; };
  return { atisStore, grpc, broadcasts, post, records };
}

const tick = (ownerId, icao = 'LTAG') => ({ ownerId, icao, ssml: 'This is ATIS', coalition: 3, position: { lat: 1, lon: 2, alt: 3 } });

test('the ATIS loop transmits on the records\' frequencies', () => {
  const { grpc, post, records } = setup();
  post(tick('a', 'OTHR'));
  assert.deepEqual(grpc.sent.map(s => s.opts.frequency), [243000000], 'no VHF record: UHF only');
  records.OTHR = { uhf: 243.025, vhf: 118.005 };
  post(tick('a', 'OTHR'));
  assert.deepEqual(grpc.sent.slice(1).map(s => s.opts.frequency), [243025000, 118005000]);
});

test('a VHF record outside the VHF band is skipped with one warning; the UHF one still transmits', () => {
  const warnings = [];
  const { grpc, post } = setup({ BAD: { uhf: 251, vhf: 255 } }, { warn: (m) => warnings.push(m) });
  post(tick('a', 'BAD'));
  post(tick('a', 'BAD'));
  assert.deepEqual(grpc.sent.map(s => s.opts.frequency), [UHF, UHF]);
  assert.equal(warnings.length, 1, 'once, not every tick');
  assert.match(warnings[0], /BAD\/ATIS-VHF/);
});

test('a VHF record equal to the UHF one transmits once on it', () => {
  const { grpc, post } = setup({ SAME: { uhf: 121.5, vhf: 121.5 } });
  post(tick('a', 'SAME'));
  assert.deepEqual(grpc.sent.map(s => s.opts.frequency), [VHF]);
});

test('a request without ownerId or icao, or with its own frequencies, is a 400 and transmits nothing', () => {
  const { grpc, post } = setup();
  assert.equal(post({ icao: 'LTAG' }).statusCode, 400);
  assert.equal(post({ ownerId: 'a' }).statusCode, 400);
  assert.equal(post({ ownerId: 'a', icao: 'LTAG', frequencies: [UHF] }).statusCode, 400, 'frequencies come from the records');
  assert.equal(post({ ownerId: 'a', icao: 'LTAG', frequency: UHF }).statusCode, 400);
  assert.equal(grpc.sent.length, 0);
});

test('an airport with no UHF ATIS record is refused, and nothing transmits', () => {
  const { grpc, post } = setup({ LTAG: { uhf: null, vhf: 121.5 } });
  const res = post(tick('a'));
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.reason, 'no-frequency');
  assert.equal(post(tick('a', 'NONE')).statusCode, 404);
  assert.equal(grpc.sent.length, 0);
});

test('a record changed mid-loop: the frequency no longer used is released at the next tick', () => {
  const { atisStore, grpc, post, records } = setup();
  post(tick('a'));
  records.LTAG = { uhf: 251, vhf: null };
  post(tick('a'));
  assert.equal(grpc.sent[1].call.cancelled, true, 'the old VHF call is cancelled');
  assert.deepEqual(atisStore.getActive(), [{ frequency: UHF, ownerId: 'a' }]);
});

test('stop releases what the loop started, even after the records changed', () => {
  const { atisStore, post, records } = setup();
  post(tick('a'));
  records.LTAG = { uhf: 252, vhf: null };
  assert.deepEqual(post({ stop: true, ownerId: 'a', icao: 'LTAG' }).body, { ok: true });
  assert.deepEqual(atisStore.getActive(), []);
});

test('two frequencies start two concurrent transmits and the answer waits for both', async () => {
  const { atisStore, grpc, broadcasts, post } = setup();
  const res = post(tick('a'));
  assert.deepEqual(grpc.sent.map(s => s.opts.frequency), [UHF, VHF], 'both started before either finished');
  assert.equal(grpc.sent[0].opts.ssml, 'This is ATIS');
  assert.deepEqual(grpc.sent[1].opts.position, { lat: 1, lon: 2, alt: 3 });
  assert.deepEqual(broadcasts.at(-1), [{ frequency: UHF, ownerId: 'a' }, { frequency: VHF, ownerId: 'a' }], 'atisActive lists both');

  grpc.sent[0].resolve({ duration_ms: 4000 });
  await new Promise(r => setImmediate(r));
  assert.equal(res.body, undefined, 'no answer while the VHF call still plays');

  grpc.sent[1].resolve({ duration_ms: 6000 });
  await res.settled;
  assert.deepEqual(res.body, { ok: true, duration_ms: 6000 });
  assert.equal(atisStore.firstRefused([UHF, VHF], 'a'), null, 'both in-flight entries cleared: the owner\'s next tick may start');
  assert.equal(atisStore.firstRefused([UHF, VHF], 'b'), UHF, 'another client stays refused through the loop\'s pause');
});

test('a second client is refused on either frequency, and nothing of its start happens', () => {
  const { grpc, post, records } = setup();
  post(tick('a'));
  const before = grpc.sent.length;

  records.VONL = { uhf: 243, vhf: 121.5 };
  const onVhf = post(tick('b', 'VONL'));
  assert.equal(onVhf.statusCode, 409);
  assert.equal(onVhf.body.frequency, VHF);
  assert.equal(onVhf.body.reason, 'in-use');
  assert.match(onVhf.body.error, /121\.500/);

  records.UHFX = { uhf: 251, vhf: 118 };
  const both = post(tick('b', 'UHFX'));
  assert.equal(both.statusCode, 409);
  assert.equal(both.body.frequency, UHF, 'says which frequency refused it');
  assert.equal(grpc.sent.length, before, 'the free frequency was not started either');
});

test('the same owner may start its next tick on both frequencies', () => {
  const { grpc, post } = setup();
  post(tick('a'));
  const again = post(tick('a'));
  assert.equal(again.statusCode, 200);
  assert.equal(grpc.sent.length, 4);
});

test('one failed frequency fails the tick with which one and why', async () => {
  const { grpc, post } = setup();
  const res = post(tick('a'));
  grpc.sent[0].resolve({ duration_ms: 1 });
  grpc.sent[1].reject(new Error('SRS refused'));
  await res.settled;
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body.frequencies, [VHF]);
  assert.match(res.body.error, /121\.500: SRS refused/);
});

test('stop cancels both in-flight calls and clears both from atisActive', () => {
  const { atisStore, grpc, broadcasts, post } = setup();
  post(tick('a'));
  const res = post({ stop: true, ownerId: 'a', icao: 'LTAG' });
  assert.deepEqual(res.body, { ok: true });
  assert.deepEqual(grpc.sent.map(s => s.call.cancelled), [true, true]);
  assert.deepEqual(broadcasts.at(-1), []);
  assert.deepEqual(atisStore.getActive(), []);
});

test('a stop from another client releases nothing', () => {
  const { atisStore, grpc, post } = setup();
  post(tick('a'));
  post({ stop: true, ownerId: 'b', icao: 'LTAG' });
  assert.deepEqual(grpc.sent.map(s => s.call.cancelled), [false, false]);
  assert.equal(atisStore.getActive().length, 2);
});
