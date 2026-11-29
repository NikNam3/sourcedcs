// The DCS-gRPC protos live in the top-level dcs-grpc-protos/, one copy for
// crc-sync and the SOT. crc-sync keeps no copy of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SYNC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('crc-sync keeps no protos/ of its own', () => {
  assert.equal(fs.existsSync(path.join(SYNC_DIR, 'protos')), false);
});

test('PROTO_ROOT is the shared dcs-grpc-protos/ and holds the protos', () => {
  const { PROTO_ROOT } = require('../src/grpc-client.js');
  assert.ok(PROTO_ROOT.endsWith(`${path.sep}dcs-grpc-protos`), PROTO_ROOT);
  assert.ok(fs.existsSync(path.join(PROTO_ROOT, 'dcs/mission/v0/mission.proto')));
});
