// DCS-gRPC's SRS Transmit (grpc-client.js transmitAtis). Its one caller is crc-sync's ATIS transmitter (atis/
// transmitter.js, ADR 0189), which plays every field's ATIS again and again and warns a failure once per field: the
// client itself logs a request, a reply or a failure only at debug, or a DCS server without SRS fills the log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';

const require = createRequire(import.meta.url);
const GrpcClient = require('../src/grpc-client.js');

test('a Transmit, failed or not, logs nothing above debug: the ATIS transmitter warns once', async (t) => {
  const cap = crcLog.capture();
  t.after(() => cap.stop());
  const c = new GrpcClient({});
  let fail = true;
  c._srsSvc = { Transmit: (req, cb) => (fail ? cb(new Error('12 UNIMPLEMENTED')) : cb(null, { durationMs: 1000 })) };
  for (let i = 0; i < 3; i++) await assert.rejects(c.transmitAtis({ text: 'X', frequency: 251e6, coalition: 3 }).promise, /UNIMPLEMENTED/);
  fail = false;
  assert.deepEqual(await c.transmitAtis({ text: 'X', frequency: 251e6, coalition: 3 }).promise, { durationMs: 1000 });
  const loud = cap.records.filter(r => r.level !== 'debug');
  assert.deepEqual(loud.map(r => r.line), []);
});
