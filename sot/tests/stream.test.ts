import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { createApp } from '../src/app.ts';
import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import type { DomainRegistry } from '../src/domains/registry.ts';
import { createHub, type Hub } from '../src/stream/hub.ts';
import { createNotesTable, noteItem, testDomain } from './helpers/fake-domain.ts';

const ENV = { SOT_DATABASE_URL: 'postgres://unused', SOT_KEY_WRITER: 'wk', SOT_KEY_READER: 'rk' };
const REGISTRY: DomainRegistry = { domains: [testDomain] };
const TOPIC = 'test.note';

type Message = { id: string | null; event: string; data: unknown };

// One open stream: its status and headers, and its messages (and heartbeat comments) in arrival order.
type Stream = {
  status: number;
  headers: Headers;
  next(): Promise<Message>;
  comments(): Promise<string>;
  close(): void;
};

type Harness = {
  db: Db;
  epoch: string;
  open(query: string, opts?: { key?: string; lastEventId?: string }): Promise<Stream>;
  send(text: string): Promise<number>;
  fetch(query: string, opts?: { key?: string }): Promise<{ status: number; body: unknown }>;
};

// A tiny SSE parser: blank line ends a message; `:` lines are comments.
function readStream(response: Response, abort: AbortController): Stream {
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  const messages: Message[] = [];
  const comments: string[] = [];
  const waiters: (() => void)[] = [];
  let text = '';
  let fields: { id: string | null; event: string; data: string[] } = { id: null, event: 'message', data: [] };
  const wake = (): void => {
    for (const waiter of waiters.splice(0)) waiter();
  };
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = text.indexOf('\n')) >= 0) {
          const line = text.slice(0, newline);
          text = text.slice(newline + 1);
          if (line === '') {
            if (fields.data.length > 0) {
              messages.push({ id: fields.id, event: fields.event, data: JSON.parse(fields.data.join('\n')) });
            }
            fields = { id: null, event: 'message', data: [] };
          } else if (line.startsWith(':')) {
            comments.push(line.slice(1).trim());
          } else {
            const colon = line.indexOf(':');
            const name = line.slice(0, colon);
            const value = line.slice(colon + 1).replace(/^ /, '');
            if (name === 'id') fields.id = value;
            else if (name === 'event') fields.event = value;
            else if (name === 'data') fields.data.push(value);
          }
        }
        wake();
      }
    } catch {
      // aborted
    }
  })();
  const take = async <T>(queue: T[]): Promise<T> => {
    const deadline = Date.now() + 5000;
    while (queue.length === 0) {
      if (Date.now() > deadline) throw new Error('no message within 5 s');
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 100);
      });
    }
    return queue.shift() as T;
  };
  return {
    status: response.status,
    headers: response.headers,
    next: () => take(messages),
    comments: () => take(comments),
    close: () => {
      abort.abort();
    },
  };
}

async function withStream(
  fn: (h: Harness) => Promise<void>,
  opts: { heartbeatMs?: number; hub?: Hub; wrap?: (db: Db) => Db } = {},
): Promise<void> {
  const raw = await createPgliteDb();
  const streams: Stream[] = [];
  try {
    await migrate(raw);
    await createNotesTable(raw);
    const db = opts.wrap === undefined ? raw : opts.wrap(raw);
    const deps: Parameters<typeof createApp>[0] = { env: ENV, db, registry: REGISTRY };
    if (opts.heartbeatMs !== undefined) deps.streamHeartbeatMs = opts.heartbeatMs;
    if (opts.hub !== undefined) deps.hub = opts.hub;
    const server: Server = createApp(deps).listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    const { rows } = await raw.query<{ value: string }>("select value from sot_core.meta where key = 'epoch'");
    const harness: Harness = {
      db: raw,
      epoch: rows[0]?.value ?? '',
      async open(query, o = {}) {
        const headers: Record<string, string> = { authorization: `Bearer ${o.key ?? 'rk'}` };
        if (o.lastEventId !== undefined) headers['last-event-id'] = o.lastEventId;
        const abort = new AbortController();
        const response = await fetch(`${base}/v1/stream${query}`, { headers, signal: abort.signal });
        const stream = readStream(response, abort);
        streams.push(stream);
        return stream;
      },
      async send(text) {
        const response = await fetch(`${base}/v1/test/note`, {
          method: 'POST',
          headers: { authorization: 'Bearer wk', 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
        });
        const body = (await response.json()) as { seq: number };
        assert.equal(response.status, 200);
        return body.seq;
      },
      async fetch(query, o = {}) {
        const headers: Record<string, string> = {};
        if (o.key !== undefined) headers['authorization'] = `Bearer ${o.key}`;
        const response = await fetch(`${base}/v1/stream${query}`, { headers });
        return { status: response.status, body: await response.json() };
      },
    };
    try {
      await fn(harness);
    } finally {
      for (const stream of streams) stream.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  } finally {
    await raw.close();
  }
}

const change = (seq: number, text: string) => ({ topic: TOPIC, seq, payload: { text } });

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
  const hub = createHub();
  const subscriptions = { open: 0 };
  // A function, not the property: the assert below would narrow the property for the loop after it.
  const open = (): number => subscriptions.open;
  const counting: Hub = {
    publish: (topic, seq, payload) => {
      hub.publish(topic, seq, payload);
    },
    subscribe(topics, fn) {
      subscriptions.open += 1;
      const unsubscribe = hub.subscribe(topics, fn);
      return () => {
        subscriptions.open -= 1;
        unsubscribe();
      };
    },
  };
  return withStream(
    async (h) => {
      const stream = await h.open('?topics=test.note');
      await stream.next();
      assert.equal(open(), 1);
      stream.close();
      const deadline = Date.now() + 5000;
      while (open() !== 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(open(), 0);
    },
    { hub: counting },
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
