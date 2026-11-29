import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import express from 'express';

import { readActor } from '../src/auth/actor.ts';
import { requireApp } from '../src/auth/app-keys.ts';
import { canSend } from '../src/auth/senders.ts';

// Serves requireApp in front of a route that echoes res.locals.app, and makes one GET.
async function whoAmI(
  appKeys: ReadonlyMap<string, string>,
  authorization?: string,
): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.get('/who', requireApp(appKeys), (_req, res) => {
    res.json({ app: res.locals['app'] as unknown });
  });
  const server: Server = app.listen(0);
  await new Promise<void>((resolve) =>
    server.once('listening', () => {
      resolve();
    }),
  );
  try {
    const { port } = server.address() as AddressInfo;
    const headers: Record<string, string> = authorization === undefined ? {} : { authorization };
    const response = await fetch(`http://127.0.0.1:${String(port)}/who`, { headers });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  }
}

const KEYS = new Map([
  ['crc-sync', 'k1'],
  ['sourcedcs-web', 'k3'],
]);

test('a matching bearer key sets res.locals.app to its app id', async () => {
  assert.deepEqual(await whoAmI(KEYS, 'Bearer k1'), { status: 200, body: { app: 'crc-sync' } });
  assert.deepEqual(await whoAmI(KEYS, 'Bearer k3'), { status: 200, body: { app: 'sourcedcs-web' } });
});

test('a wrong key, no header or a non-bearer header is 401', async () => {
  const unauthorized = { status: 401, body: { error: 'Invalid or missing SOT app key' } };
  assert.deepEqual(await whoAmI(KEYS, 'Bearer k2'), unauthorized);
  assert.deepEqual(await whoAmI(KEYS), unauthorized);
  assert.deepEqual(await whoAmI(KEYS, 'k1'), unauthorized);
  assert.deepEqual(await whoAmI(KEYS, 'Bearer '), unauthorized);
});

test('no keys configured at all is 503', async () => {
  assert.deepEqual(await whoAmI(new Map(), 'Bearer k1'), {
    status: 503,
    body: { state: 'NONE', reason: 'NOT_CONFIGURED' },
  });
});

test('canSend is true only for an app in the item sender set', () => {
  const senders = new Map([['sim.time', new Set(['sot'])]]);
  assert.equal(canSend(senders, 'sim.time', 'crc-sync'), false);
  assert.equal(canSend(senders, 'sim.time', 'sot'), true);
  assert.equal(canSend(senders, 'other.item', 'sot'), false);
});

test('readActor reads the X-SOT-Actor JSON', () => {
  assert.deepEqual(readActor('{"sub":"u1","name":"Nik"}'), { sub: 'u1', name: 'Nik' });
  assert.deepEqual(readActor(undefined), { sub: null, name: null });
  assert.deepEqual(readActor('{"sub":"u1"}'), { sub: 'u1', name: null });
  assert.deepEqual(readActor('{"sub":null,"name":"Nik"}'), { sub: null, name: 'Nik' });
});

test('readActor refuses malformed JSON or a non-string field', () => {
  const error = { error: 'X-SOT-Actor must be {"sub","name"} JSON' };
  assert.deepEqual(readActor('{'), error);
  assert.deepEqual(readActor('{"sub":1,"name":"Nik"}'), error);
  assert.deepEqual(readActor('{"sub":"u1","name":7}'), error);
  assert.deepEqual(readActor('{"sub":"u1","role":"admin"}'), error);
  assert.deepEqual(readActor('"u1"'), error);
  assert.deepEqual(readActor('null'), error);
  assert.deepEqual(readActor('["u1"]'), error);
});
