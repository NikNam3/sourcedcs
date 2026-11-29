// The stream tests' harness: an SOT app over PGlite with the fake domain, a tiny SSE parser over fetch, and a hub
// that counts its open subscriptions.

import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createApp } from '../../src/app.ts';
import type { Db } from '../../src/db/db.ts';
import { migrate } from '../../src/db/migrate.ts';
import { createPgliteDb } from '../../src/db/pglite.ts';
import type { DomainRegistry } from '../../src/domains/registry.ts';
import { createHub, type Hub } from '../../src/stream/hub.ts';
import { createNotesTable, testDomain } from './fake-domain.ts';
import { BASE_ENV } from './env.ts';

export const ENV = { ...BASE_ENV, SOT_KEY_WRITER: 'wk', SOT_KEY_READER: 'rk' };
export const REGISTRY: DomainRegistry = { domains: [testDomain] };
export const TOPIC = 'test.note';

export type Message = { id: string | null; event: string; data: unknown };

// One open stream: its status and headers, and its messages (and heartbeat comments) in arrival order.
export type Stream = {
  status: number;
  headers: Headers;
  next(): Promise<Message>;
  comments(): Promise<string>;
  ended: Promise<void>; // resolves when the server ends the body
  close(): void;
};

export type Harness = {
  db: Db;
  server: Server;
  epoch: string;
  open(query: string, opts?: { key?: string; lastEventId?: string }): Promise<Stream>;
  send(text: string): Promise<number>;
  fetch(query: string, opts?: { key?: string }): Promise<{ status: number; body: unknown }>;
};

// A tiny SSE parser: blank line ends a message; `:` lines are comments.
export function readStream(response: Response, abort: AbortController): Stream {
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
  // Ends when the body ends or breaks (a server that destroys the connection), or the test aborts.
  const ended = (async () => {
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
      // aborted, or the connection was destroyed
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
    ended,
    close: () => {
      abort.abort();
    },
  };
}

export async function withStream(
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
      server,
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

export const change = (seq: number, text: string) => ({ topic: TOPIC, seq, payload: { text } });

// A hub that counts its open subscriptions (each subscribe until its first unsubscribe); open() is a function so an assert on it never narrows a later read.
export function countingHub(): { hub: Hub; open: () => number } {
  const inner = createHub();
  const subscriptions = { open: 0 };
  const hub: Hub = {
    publish: (topic, seq, payload) => {
      inner.publish(topic, seq, payload);
    },
    subscribe(topics, fn) {
      subscriptions.open += 1;
      const unsubscribe = inner.subscribe(topics, fn);
      // Idempotent, as the Hub contract says: only the first call counts.
      const state = { done: false };
      return () => {
        if (state.done) return;
        state.done = true;
        subscriptions.open -= 1;
        unsubscribe();
      };
    },
  };
  return { hub, open: () => subscriptions.open };
}

// Polls until the condition holds, at most 5 s.
export async function waitFor(condition: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 5000;
  while (!condition() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  return condition();
}
