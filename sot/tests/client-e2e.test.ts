// sot-client against the real SOT app on PGlite: a writer sends, a subscribed reader follows, and after a restart
// on the same database and port the reader catches up on what was sent in between, with no resync.

import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { createApp } from '../src/app.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createNotesTable } from './helpers/fake-domain.ts';
import { ENV, REGISTRY, TOPIC, waitFor } from './helpers/sse-harness.ts';

type SotClient = typeof import('../../sot-client/index.js');
type Change = import('../../sot-client/index.js').Change;

const require = createRequire(import.meta.url);
const { createSotClient } = require('../../sot-client/index.js') as SotClient;

async function listen(db: Db, port: number): Promise<Server> {
  const server = createApp({ env: ENV, db, registry: REGISTRY }).listen(port, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  return server;
}

async function stop(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
}

test('a subscribed reader follows a writer, and catches up across a restart without a resync', async () => {
  const db = await createPgliteDb();
  await migrate(db);
  await createNotesTable(db);
  let server = await listen(db, 0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${String(port)}`;
  const writer = createSotClient({ baseUrl, appKey: 'wk' });
  const reader = createSotClient({ baseUrl, appKey: 'rk' });
  const events: ([kind: 'resync', topic: string] | [kind: 'change', change: Change])[] = [];
  const states: string[] = [];
  const sub = reader.subscribe([TOPIC], {
    onChange: (change) => events.push(['change', change]),
    onResync: (topic) => events.push(['resync', topic]),
    onState: (state) => states.push(state),
  });
  try {
    assert.deepEqual(await reader.get('test', 'note'), { state: 'NONE', reason: 'NO_NOTE' });
    assert.ok(await waitFor(() => events.length === 1), 'the first resync within 5 s');
    assert.deepEqual(await writer.send('test', 'note', { text: 'one' }), { ok: true, seq: 1 });
    assert.ok(await waitFor(() => events.length === 2), 'the first change within 5 s');
    assert.deepEqual(events, [
      ['resync', TOPIC],
      ['change', { topic: TOPIC, seq: 1, payload: { text: 'one' } }],
    ]);
    const read = await reader.get('test', 'note');
    assert.equal(read.state, 'OK');

    // Down: the changes go in through a second app on another port, sharing the database.
    await stop(server);
    assert.ok(await waitFor(() => states.at(-1) === 'reconnecting'), 'the reader sees the drop');
    assert.deepEqual(await reader.get('test', 'note'), { ...read, old: true });
    const side = await listen(db, 0);
    const sideUrl = `http://127.0.0.1:${String((side.address() as AddressInfo).port)}`;
    const sideWriter = createSotClient({ baseUrl: sideUrl, appKey: 'wk' });
    assert.deepEqual(await sideWriter.send('test', 'note', { text: 'two' }), { ok: true, seq: 2 });
    assert.deepEqual(await sideWriter.send('test', 'note', { text: 'three' }), { ok: true, seq: 3 });
    await stop(side);

    server = await listen(db, port);
    assert.ok(await waitFor(() => events.length === 4), 'the caught-up changes within 5 s');
    assert.deepEqual(events.slice(2), [
      ['change', { topic: TOPIC, seq: 2, payload: { text: 'two' } }],
      ['change', { topic: TOPIC, seq: 3, payload: { text: 'three' } }],
    ]);
    assert.deepEqual(states, ['live', 'reconnecting', 'live']);
  } finally {
    sub.close();
    await stop(server);
    await db.close();
  }
});
