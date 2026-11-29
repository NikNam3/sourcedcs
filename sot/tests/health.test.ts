import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import express from 'express';

import { createApp, type Db } from '../src/app.ts';
import { healthRoutes } from '../src/routes/health.ts';
import { BASE_ENV } from './helpers/env.ts';

const ENV = BASE_ENV;

function fakeDb(query: Db['query']): Db {
  return {
    query,
    transaction: () => Promise.reject(new Error('not used')),
    close: () => Promise.resolve(),
  };
}

async function getHealth(app: express.Express): Promise<{ status: number; body: unknown }> {
  const server: Server = app.listen(0);
  await new Promise<void>((resolve) =>
    server.once('listening', () => {
      resolve();
    }),
  );
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${String(port)}/healthz`);
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  }
}

test('healthz answers OK with db up when select 1 succeeds', async () => {
  const queries: string[] = [];
  const db = fakeDb((sql) => {
    queries.push(sql);
    return Promise.resolve({ rows: [] });
  });
  const { status, body } = await getHealth(createApp({ env: ENV, db }));
  assert.equal(status, 200);
  assert.deepEqual(queries, ['select 1']);
  const answer = body as { state: string; value: unknown; asOf: string };
  assert.equal(answer.state, 'OK');
  assert.deepEqual(answer.value, { db: 'up' });
  assert.equal(new Date(answer.asOf).toISOString(), answer.asOf);
});

test('healthz answers 503 DB_UNAVAILABLE when the database fails', async () => {
  const db = fakeDb(() => Promise.reject(new Error('connection refused')));
  const { status, body } = await getHealth(createApp({ env: ENV, db }));
  assert.equal(status, 503);
  assert.deepEqual(body, { state: 'NONE', reason: 'DB_UNAVAILABLE' });
});

test('healthz answers 503 DB_UNAVAILABLE when the database does not answer in time', async () => {
  const db = fakeDb(() => new Promise(() => undefined));
  const app = express();
  app.use(healthRoutes(db, 50));
  const started = Date.now();
  const { status, body } = await getHealth(app);
  assert.equal(status, 503);
  assert.deepEqual(body, { state: 'NONE', reason: 'DB_UNAVAILABLE' });
  assert.ok(Date.now() - started < 2000);
});

test('createApp reads the config: a missing SOT_DATABASE_URL is an error naming it', () => {
  const db = fakeDb(() => Promise.resolve({ rows: [] }));
  assert.throws(() => createApp({ env: {}, db }), /SOT_DATABASE_URL/);
});
