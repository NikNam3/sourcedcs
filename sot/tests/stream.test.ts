import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { noteItem } from './helpers/fake-domain.ts';
import { change, countingHub, TOPIC, waitFor, withStream } from './helpers/sse-harness.ts';

test('a fresh connect gets one resync per topic, with the stream headers', () =>
  withStream(async (h) => {
    const stream = await h.open('?topics=test.note');
    assert.equal(stream.status, 200);
    assert.equal(stream.headers.get('content-type'), 'text/event-stream');
    assert.equal(stream.headers.get('cache-control'), 'no-cache');
    assert.equal(stream.headers.get('x-accel-buffering'), 'no');
    assert.deepEqual(await stream.next(), { id: `${h.epoch}~test.note=0`, event: 'resync', data: { topic: TOPIC } });
  }));

test('a send goes out live as one change whose id carries the seq', () =>
  withStream(async (h) => {
    const stream = await h.open('?topics=test.note');
    await stream.next();
    await h.send('one');
    const message = await stream.next();
    assert.equal(message.event, 'change');
    assert.deepEqual(message.data, change(1, 'one'));
    assert.ok(message.id?.includes('test.note=1') === true);
    assert.equal(message.id, `${h.epoch}~test.note=1`);
  }));

test('a reconnect with the last id gets exactly the changes it missed, then live', () =>
  withStream(async (h) => {
    const first = await h.open('?topics=test.note');
    await first.next();
    await h.send('one');
    const { id } = await first.next();
    first.close();
    await h.send('two');
    await h.send('three');
    const second = await h.open('?topics=test.note', { lastEventId: id ?? '' });
    assert.deepEqual(await second.next(), { id: `${h.epoch}~test.note=2`, event: 'change', data: change(2, 'two') });
    assert.deepEqual(await second.next(), {
      id: `${h.epoch}~test.note=3`,
      event: 'change',
      data: change(3, 'three'),
    });
    await h.send('four');
    assert.deepEqual((await second.next()).data, change(4, 'four'));
  }));

test('the cursor may come in the query for clients that cannot set headers', () =>
  withStream(async (h) => {
    await h.send('one');
    await h.send('two');
    const stream = await h.open(`?topics=test.note&cursor=${encodeURIComponent(`${h.epoch}~test.note=1`)}`);
    assert.deepEqual((await stream.next()).data, change(2, 'two'));
  }));

test('a reconnect with an up-to-date cursor stays silent until the next change', () =>
  withStream(async (h) => {
    await h.send('one');
    const stream = await h.open('?topics=test.note', { lastEventId: `${h.epoch}~test.note=1` });
    await h.send('two');
    assert.deepEqual((await stream.next()).data, change(2, 'two'));
  }));

test('a cursor older than the kept events gets resync, not the 1004 changes', () =>
  withStream(async (h) => {
    const quiet = { publish: () => undefined };
    for (let i = 1; i <= 1005; i += 1) {
      const result = await submitChange(h.db, {
        domain: 'test',
        item: 'note',
        def: noteItem,
        app: 'writer',
        actor: { sub: null, name: null },
        body: { text: `n${String(i)}` },
        hub: quiet,
      });
      assert.equal(result.status, 200);
    }
    const stream = await h.open('?topics=test.note', { lastEventId: `${h.epoch}~test.note=1` });
    assert.deepEqual(await stream.next(), {
      id: `${h.epoch}~test.note=1005`,
      event: 'resync',
      data: { topic: TOPIC },
    });
    await h.send('after');
    assert.deepEqual((await stream.next()).data, change(1006, 'after'));
  }));

test('a cursor at the oldest kept event minus 1 still replays', () =>
  withStream(async (h) => {
    // With 3 events kept from seq 1, a cursor at 0 is the edge: it replays all three.
    await h.send('one');
    await h.send('two');
    const stream = await h.open('?topics=test.note', { lastEventId: `${h.epoch}~test.note=0` });
    assert.deepEqual((await stream.next()).data, change(1, 'one'));
    assert.deepEqual((await stream.next()).data, change(2, 'two'));
  }));

test('a cursor from another epoch gets resync', () =>
  withStream(async (h) => {
    await h.send('one');
    const stream = await h.open('?topics=test.note', { lastEventId: 'other-epoch~test.note=0' });
    assert.deepEqual(await stream.next(), { id: `${h.epoch}~test.note=1`, event: 'resync', data: { topic: TOPIC } });
  }));

test('a cursor ahead of the topic gets resync', () =>
  withStream(async (h) => {
    await h.send('one');
    const stream = await h.open('?topics=test.note', { lastEventId: `${h.epoch}~test.note=9` });
    assert.deepEqual(await stream.next(), { id: `${h.epoch}~test.note=1`, event: 'resync', data: { topic: TOPIC } });
  }));

test('a garbage Last-Event-ID gets resync, then live', () =>
  withStream(async (h) => {
    const stream = await h.open('?topics=test.note', { lastEventId: 'garbage' });
    assert.equal((await stream.next()).event, 'resync');
    await h.send('one');
    assert.deepEqual((await stream.next()).data, change(1, 'one'));
  }));

test('an unknown topic gets resync, stays silent, and is not in the cursor', () =>
  withStream(async (h) => {
    const stream = await h.open('?topics=test.nope,test.note');
    assert.deepEqual(await stream.next(), {
      id: `${h.epoch}~`,
      event: 'resync',
      data: { topic: 'test.nope' },
    });
    assert.deepEqual(await stream.next(), { id: `${h.epoch}~test.note=0`, event: 'resync', data: { topic: TOPIC } });
    await h.send('one');
    assert.deepEqual((await stream.next()).data, change(1, 'one'));
  }));

test('a missing or wrong key is 401 before any stream starts; empty topics are 400', () =>
  withStream(async (h) => {
    assert.equal((await h.fetch('?topics=test.note')).status, 401);
    assert.equal((await h.fetch('?topics=test.note', { key: 'nope' })).status, 401);
    for (const query of ['?topics=', '', '?topics=a,,b', '?topics=a&topics=b']) {
      const reply = await h.fetch(query, { key: 'rk' });
      assert.equal(reply.status, 400, query);
      assert.equal((reply.body as { error: unknown }).error, 'invalid topics');
    }
  }));

test('a heartbeat comment goes out every interval', () =>
  withStream(
    async (h) => {
      const stream = await h.open('?topics=test.note');
      assert.equal(await stream.comments(), 'hb');
      assert.equal(await stream.comments(), 'hb');
    },
    { heartbeatMs: 20 },
  ));

test('a disconnect unsubscribes from the hub', () => {
  const { hub, open } = countingHub();
  return withStream(
    async (h) => {
      const stream = await h.open('?topics=test.note');
      await stream.next();
      assert.equal(open(), 1);
      stream.close();
      assert.ok(await waitFor(() => open() === 0));
    },
    { hub },
  );
});

test('an unreachable database answers 503 DB_UNAVAILABLE before any stream, and drops its subscription', () => {
  const { hub, open } = countingHub();
  const refused = (): Promise<never> =>
    Promise.reject(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }));
  const failing = (db: Db): Db => ({ ...db, query: refused, transaction: refused });
  return withStream(
    async (h) => {
      assert.deepEqual(await h.fetch('?topics=test.note', { key: 'rk' }), {
        status: 503,
        body: { state: 'NONE', reason: 'DB_UNAVAILABLE' },
      });
      assert.equal(open(), 0);
    },
    { hub, wrap: failing },
  );
});

// A send that commits after the stream subscribed to the hub but before the stream went live is neither lost nor
// delivered twice. The wrapper makes the send land just before or just after the Nth read of sot_core.events outside
// a transaction: the stream's catch-up reads (the state read, then the replay read). The pipeline's own queries all
// run inside its transaction, which the wrapper leaves alone.
for (const [when, read] of [
  ['before', 1],
  ['before', 2],
  ['after', 2],
] as const) {
  test(`a send landing ${when} catch-up read ${String(read)} is delivered exactly once`, () => {
    let reads = 0;
    let armed = false;
    let send: (() => Promise<unknown>) | undefined;
    const wrap = (db: Db): Db => ({
      ...db,
      // R is the caller's row type, as in Db.query.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
      async query<R>(sql: string, params?: unknown[]) {
        const hit = armed && sql.includes('sot_core.events') && (reads += 1) === read;
        if (hit) armed = false;
        if (hit && when === 'before') await send?.();
        const result = await db.query<R>(sql, params);
        if (hit && when === 'after') await send?.();
        return result;
      },
    });
    return withStream(
      async (h) => {
        await h.send('one');
        send = () => h.send('two');
        armed = true;
        const stream = await h.open('?topics=test.note', { lastEventId: `${h.epoch}~test.note=0` });
        assert.equal(armed, false, 'the send did not land in the window');
        assert.deepEqual((await stream.next()).data, change(1, 'one'));
        assert.deepEqual((await stream.next()).data, change(2, 'two'));
        await h.send('three');
        assert.deepEqual((await stream.next()).data, change(3, 'three'));
      },
      { wrap },
    );
  });
}
