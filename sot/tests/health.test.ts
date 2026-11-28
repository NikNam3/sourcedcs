import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { createApp, type Db } from '../src/app.ts';

async function getHealth(db: Db): Promise<{ status: number; body: unknown }> {
  const server = createApp({ env: {}, db }).listen(0);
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
  const db: Db = {
    query: (sql) => {
      queries.push(sql);
      return Promise.resolve({ rows: [{ '?column?': 1 }] });
    },
  };
  const { status, body } = await getHealth(db);
  assert.equal(status, 200);
  assert.deepEqual(queries, ['select 1']);
  const answer = body as { state: string; value: unknown; asOf: string };
  assert.equal(answer.state, 'OK');
  assert.deepEqual(answer.value, { db: 'up' });
  assert.equal(new Date(answer.asOf).toISOString(), answer.asOf);
});

test('healthz answers 503 DB_UNAVAILABLE when the database fails', async () => {
  const db: Db = { query: () => Promise.reject(new Error('connection refused')) };
  const { status, body } = await getHealth(db);
  assert.equal(status, 503);
  assert.deepEqual(body, { state: 'NONE', reason: 'DB_UNAVAILABLE' });
});
