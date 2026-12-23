// The DCS-gRPC login: with CRCSYNC_DCS_GRPC_TOKEN set, every call carries it as X-API-Key (DCS-gRPC 0.8's `auth`);
// unset or empty, no call carries the header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crcLog from '../src/log.js';
import { until } from './helpers/wait.mjs';

const require = createRequire(import.meta.url);
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const GrpcClient = require('../src/grpc-client.js');
const { createEvalClient } = require('../tools/terrain/eval-client.js');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../dcs-grpc-protos');
const load = (file) => grpc.loadPackageDefinition(protoLoader.loadSync(path.join(ROOT, file), { keepCase: true, includeDirs: [ROOT] })).dcs;

// Records the X-API-Key values of each call, by method.
async function fakeDcs(t) {
  const seen = new Map();
  const note = (name, call) => seen.set(name, call.metadata.get('x-api-key'));
  const server = new grpc.Server();
  server.addService(load('dcs/mission/v0/mission.proto').mission.v0.MissionService.service, {
    StreamUnits(call) { note('StreamUnits', call); call.on('error', () => {}); },
    StreamEvents(call) { note('StreamEvents', call); call.on('error', () => {}); },
  });
  server.addService(load('dcs/custom/v0/custom.proto').custom.v0.CustomService.service, {
    Eval(call, cb) { note('Eval', call); cb(null, { json: JSON.stringify('1') }); },
  });
  const port = await new Promise((resolve, reject) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) => (e ? reject(e) : resolve(p))));
  t.after(() => server.forceShutdown());
  return { host: `127.0.0.1:${port}`, seen };
}

async function headersWith(t, env) {
  const cap = crcLog.capture();
  t.after(() => cap.stop());
  const dcs = await fakeDcs(t);
  const full = { DCS_GRPC_HOST: dcs.host, ...env };
  const client = new GrpcClient({ env: full });
  t.after(() => client.close());
  client.connect();
  await until(() => dcs.seen.has('StreamUnits') && dcs.seen.has('StreamEvents'), 15000);
  const evalClient = createEvalClient(full);
  t.after(() => evalClient.close());
  await evalClient.evalLua('return 1');
  return dcs.seen;
}

test('with a token every call carries it as X-API-Key', async (t) => {
  const seen = await headersWith(t, { CRCSYNC_DCS_GRPC_TOKEN: 's3cret' });
  for (const name of ['StreamUnits', 'StreamEvents', 'Eval']) assert.deepEqual(seen.get(name), ['s3cret'], name);
});

test('with an empty token no call carries the header', async (t) => {
  const seen = await headersWith(t, { CRCSYNC_DCS_GRPC_TOKEN: '' });
  for (const name of ['StreamUnits', 'StreamEvents', 'Eval']) assert.deepEqual(seen.get(name), [], name);
});
