import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { createApp } from '../src/app.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { DomainRefusal } from '../src/domain-refusal.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import type { ApplyContext, ApplyOutcome, DomainRegistry } from '../src/domains/registry.ts';
import { createNotesTable, noteItem, testDomain } from './helpers/fake-domain.ts';
import { BASE_ENV } from './helpers/env.ts';

const ENV = { ...BASE_ENV, SOT_KEY_WRITER: 'wk', SOT_KEY_READER: 'rk' };
const REGISTRY: DomainRegistry = { domains: [testDomain] };

type Reply = { status: number; type: string | null; body: unknown };
type Call = (
  method: 'GET' | 'POST',
  path: string,
  opts?: { key?: string; body?: string; actor?: string },
) => Promise<Reply>;

async function serve(db: Db, registry: DomainRegistry, fn: (call: Call) => Promise<void>): Promise<void> {
  const server: Server = createApp({ env: ENV, db, registry }).listen(0);
  await new Promise<void>((resolve) =>
    server.once('listening', () => {
      resolve();
    }),
  );
  const { port } = server.address() as AddressInfo;
  const call: Call = async (method, path, opts = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (opts.key !== undefined) headers['authorization'] = `Bearer ${opts.key}`;
    if (opts.actor !== undefined) headers['x-sot-actor'] = opts.actor;
    const init: RequestInit = { method, headers };
    if (opts.body !== undefined) init.body = opts.body;
    const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, init);
    return { status: response.status, type: response.headers.get('content-type'), body: await response.json() };
  };
  try {
    await fn(call);
  } finally {
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  }
}

async function withNotes(fn: (call: Call, db: Db) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await createNotesTable(db);
    await serve(db, REGISTRY, (call) => fn(call, db));
  } finally {
    await db.close();
  }
}

const refused = (): Promise<never> =>
  Promise.reject(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }));
const failingDb: Db = {
  query: refused,
  transaction: refused,
  close: () => Promise.resolve(),
};

test('GET before any write answers NONE NO_NOTE', () =>
  withNotes(async (call) => {
    assert.deepEqual(await call('GET', '/v1/test/note', { key: 'rk' }), {
      status: 200,
      type: 'application/json; charset=utf-8',
      body: { state: 'NONE', reason: 'NO_NOTE' },
    });
  }));

test('a POST by a sender answers its seq, then GET answers OK with the text', () =>
  withNotes(async (call, db) => {
    const actor = JSON.stringify({ sub: 'u-1', name: 'Viper' });
    const posted = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"hello"}', actor });
    assert.deepEqual(posted.body, { seq: 1 });
    assert.equal(posted.status, 200);
    const read = await call('GET', '/v1/test/note', { key: 'rk' });
    assert.equal(read.status, 200);
    const answer = read.body as { state: string; value: unknown; asOf: string };
    assert.equal(answer.state, 'OK');
    assert.deepEqual(answer.value, { text: 'hello' });
    assert.equal(new Date(answer.asOf).toISOString(), answer.asOf);
    const audit = await db.query('select app, actor_sub, actor_name from sot_core.audit');
    assert.deepEqual(audit.rows, [{ app: 'writer', actor_sub: 'u-1', actor_name: 'Viper' }]);
  }));

test('a POST by an app that is not a sender is 403', () =>
  withNotes(async (call) => {
    const reply = await call('POST', '/v1/test/note', { key: 'rk', body: '{"text":"hello"}' });
    assert.equal(reply.status, 403);
    assert.equal(typeof (reply.body as { error: unknown }).error, 'string');
  }));

test('an invalid body, invalid JSON or a bare primitive body is 400 with error and detail', () =>
  withNotes(async (call) => {
    const invalid = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":1}' });
    assert.deepEqual(invalid, {
      status: 400,
      type: 'application/json; charset=utf-8',
      body: { error: 'invalid body', detail: 'text must be a string' },
    });
    const malformed = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":' });
    assert.equal(malformed.status, 400);
    const body = malformed.body as { error: unknown; detail: unknown };
    assert.equal(typeof body.error, 'string');
    assert.equal(typeof body.detail, 'string');
    // express.json() is strict: a bare primitive or null is 400 before the domain's validate.
    for (const primitive of ['null', '"x"', '1', 'true']) {
      const reply = await call('POST', '/v1/test/note', { key: 'wk', body: primitive });
      assert.equal(reply.status, 400, primitive);
      assert.equal((reply.body as { error: unknown }).error, 'invalid request', primitive);
    }
  }));

test('a malformed X-SOT-Actor header on POST is 400 with error and detail, and nothing is written', () =>
  withNotes(async (call, db) => {
    const reply = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"x"}', actor: '{"sub":1}' });
    assert.equal(reply.status, 400);
    const body = reply.body as { error: unknown; detail: unknown };
    assert.equal(typeof body.error, 'string');
    assert.equal(typeof body.detail, 'string');
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from sot_core.audit');
    assert.deepEqual(rows, [{ n: 0 }]);
  }));

test('an unknown domain or item is 404 unknown item, also for an Object.prototype name', () =>
  withNotes(async (call) => {
    const unknown = { status: 404, type: 'application/json; charset=utf-8', body: { error: 'unknown item' } };
    assert.deepEqual(await call('GET', '/v1/nope/x', { key: 'rk' }), unknown);
    assert.deepEqual(await call('GET', '/v1/test/nope', { key: 'rk' }), unknown);
    assert.deepEqual(await call('GET', '/v1/test/constructor', { key: 'rk' }), unknown);
    assert.deepEqual(await call('POST', '/v1/nope/x', { key: 'wk', body: '{}' }), unknown);
  }));

test('the domain routes sit behind the app key', () =>
  withNotes(async (call) => {
    assert.equal((await call('GET', '/v1/test/note')).status, 401);
    assert.equal((await call('POST', '/v1/test/note', { key: 'bad', body: '{"text":"x"}' })).status, 401);
  }));

test('any other path is a JSON 404 not found', () =>
  withNotes(async (call) => {
    assert.deepEqual(await call('GET', '/nowhere'), {
      status: 404,
      type: 'application/json; charset=utf-8',
      body: { error: 'not found' },
    });
  }));

test('an unreachable database is 503 DB_UNAVAILABLE on GET and on POST', () =>
  serve(failingDb, REGISTRY, async (call) => {
    const unavailable = {
      status: 503,
      type: 'application/json; charset=utf-8',
      body: { state: 'NONE', reason: 'DB_UNAVAILABLE' },
    };
    assert.deepEqual(await call('GET', '/v1/test/note', { key: 'rk' }), unavailable);
    assert.deepEqual(await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"x"}' }), unavailable);
  }));

test('any other error is a JSON 500 internal error with no stack', (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  const broken: DomainRegistry = {
    domains: [
      { name: 'test', items: { note: { ...noteItem, read: () => Promise.reject(new TypeError('bug at x.ts:1')) } } },
    ],
  };
  return serve(failingDb, broken, async (call) => {
    assert.deepEqual(await call('GET', '/v1/test/note', { key: 'rk' }), {
      status: 500,
      type: 'application/json; charset=utf-8',
      body: { error: 'internal error' },
    });
    assert.equal(logged.mock.callCount(), 1);
  });
});

test('a non-database error thrown inside the change transaction stays a 500, and nothing is written', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  const bug = () => Promise.reject(new TypeError('bug in apply'));
  const broken: DomainRegistry = { domains: [{ name: 'test', items: { note: { ...noteItem, apply: bug } } }] };
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await createNotesTable(db);
    await serve(db, broken, async (call) => {
      const reply = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"x"}' });
      assert.deepEqual(reply.body, { error: 'internal error' });
      assert.equal(reply.status, 500);
    });
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from sot_core.topics');
    assert.deepEqual(rows, [{ n: 0 }]);
    assert.equal(logged.mock.callCount(), 1);
  } finally {
    await db.close();
  }
});

test('an apply that violates a unique constraint is 500, logged with SQLSTATE and item but no body value', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  const insertTwice = async (tx: Db, value: unknown): Promise<ApplyOutcome> => {
    const { text } = value as { text: string };
    await tx.query('insert into sot_test.notes (id, text) values (1, $1)', [text]);
    await tx.query('insert into sot_test.notes (id, text) values (1, $1)', [text]);
    return { payload: { text } };
  };
  const broken: DomainRegistry = { domains: [{ name: 'test', items: { note: { ...noteItem, apply: insertTwice } } }] };
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await createNotesTable(db);
    await serve(db, broken, async (call) => {
      const reply = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"secret-value"}' });
      assert.deepEqual(reply.body, { error: 'internal error' });
      assert.equal(reply.status, 500);
    });
    assert.equal(logged.mock.callCount(), 1);
    const line = logged.mock.calls[0]?.arguments.map(String).join(' ') ?? '';
    assert.match(line, /23505/);
    assert.match(line, /test\.note/);
    assert.doesNotMatch(line, /secret-value/);
    assert.equal(await count(db), 0);
  } finally {
    await db.close();
  }
});

async function count(db: Db): Promise<number> {
  const { rows } = await db.query<{ n: number }>('select count(*)::int as n from sot_test.notes');
  return rows[0]?.n ?? -1;
}

test('a domain or item name that is not a name is a start-up error naming it', () => {
  for (const name of ['', 'a.b', 'a~b', 'a,b', 'a=b', 'A', '-a', 'a-', 'a--b', 'a b']) {
    const badDomain: DomainRegistry = { domains: [{ name, items: { note: noteItem } }] };
    assert.throws(
      () => createApp({ env: ENV, db: failingDb, registry: badDomain }),
      (error: Error) => error.message.includes(`domain name ${JSON.stringify(name)}`),
    );
    const badItem: DomainRegistry = { domains: [{ name: 'test', items: { [name]: noteItem } }] };
    assert.throws(
      () => createApp({ env: ENV, db: failingDb, registry: badItem }),
      (error: Error) => error.message.includes(`item name ${JSON.stringify(name)}`),
    );
  }
  assert.doesNotThrow(() =>
    createApp({
      env: ENV,
      db: failingDb,
      registry: { domains: [{ name: 'flight-plans', items: { dd1801: noteItem } }] },
    }),
  );
});

test('a non-database 500 logs the name, the item and stack frames, never the message', (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  const broken: DomainRegistry = {
    domains: [
      { name: 'test', items: { note: { ...noteItem, read: () => Promise.reject(new Error('secret-value')) } } },
    ],
  };
  return serve(failingDb, broken, async (call) => {
    assert.equal((await call('GET', '/v1/test/note', { key: 'rk' })).status, 500);
    assert.equal(logged.mock.callCount(), 1);
    const line = logged.mock.calls[0]?.arguments.map(String).join(' ') ?? '';
    assert.ok(!line.includes('secret-value'), line);
    assert.match(line, /^Error on test\.note\n\s+at /);
  });
});

async function withItem(def: typeof noteItem, fn: (call: Call, db: Db) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await createNotesTable(db);
    await serve(db, { domains: [{ name: 'test', items: { note: def } }] }, (call) => fn(call, db));
  } finally {
    await db.close();
  }
}

test('a POST that the domain refuses answers its status with the error, and nothing is written', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  for (const [status, error] of [
    [409, 'note already taken'],
    [404, 'no such note'],
  ] as const) {
    const refusing = { ...noteItem, apply: () => Promise.reject(new DomainRefusal(status, error)) };
    await withItem(refusing, async (call, db) => {
      const reply = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"x"}' });
      assert.deepEqual(reply, { status, type: 'application/json; charset=utf-8', body: { error } });
      const { rows } = await db.query<{ n: number }>('select count(*)::int as n from sot_core.topics');
      assert.deepEqual(rows, [{ n: 0 }]);
    });
  }
  assert.equal(logged.mock.callCount(), 0);
});

test('a POST refused with a conflict answers it beside the error', () => {
  const refusing = {
    ...noteItem,
    apply: () => Promise.reject(new DomainRefusal(409, 'Already booked', { id: 7 })),
  };
  return withItem(refusing, async (call) => {
    const reply = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"x"}' });
    assert.equal(reply.status, 409);
    assert.deepEqual(reply.body, { error: 'Already booked', conflict: { id: 7 } });
  });
});

test('a POST whose apply has a result answers its seq and the result', () => {
  const withResult = {
    ...noteItem,
    async apply(tx: Db, value: unknown, ctx: ApplyContext) {
      const { payload } = await noteItem.apply(tx, value, ctx);
      return { payload, result: { id: 12 } };
    },
  };
  return withItem(withResult, async (call) => {
    const reply = await call('POST', '/v1/test/note', { key: 'wk', body: '{"text":"x"}' });
    assert.deepEqual(reply.body, { seq: 1, result: { id: 12 } });
    assert.equal(reply.status, 200);
  });
});
