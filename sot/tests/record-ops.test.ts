import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Actor } from '../src/auth/actor.ts';
import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { DomainRefusal } from '../src/domain-refusal.ts';
import { createRecordItem, createRecordTable, parseRecordOp } from '../src/domains/record-ops.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import type { ChangeEvent } from '../src/stream/hub.ts';

const ACTOR = { sub: null, name: 'admin' };
const table = createRecordTable('sot_test', 'things');
const SPEC = { table, notFound: 'Thing not found', exists: 'Thing already exists', validateRecord: checkThing };

function checkThing(_key: string, record: Record<string, unknown>) {
  return typeof record.n === 'number'
    ? { ok: true as const, value: { n: record.n } }
    : { ok: false as const, detail: 'n must be a number' };
}

async function withDb(fn: (db: Db) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await db.query(
      'create schema sot_test; create table sot_test.things (key text primary key, record jsonb not null)',
    );
    await fn(db);
  } finally {
    await db.close();
  }
}

function send(db: Db, def: ItemDef, body: unknown, events: ChangeEvent[] = [], actor: Actor = ACTOR, app = 'admin') {
  return submitChange(db, {
    domain: 'test',
    item: 'all',
    def,
    app,
    actor,
    body,
    hub: { publish: (topic, seq, payload) => events.push({ topic, seq, payload }) },
  });
}

test('parseRecordOp accepts a put and a delete', () => {
  assert.deepEqual(parseRecordOp({ op: 'put', key: 'Syria', record: { a: 1 } }), {
    ok: true,
    value: { op: 'put', key: 'Syria', record: { a: 1 } },
  });
  assert.deepEqual(parseRecordOp({ op: 'delete', key: 'Syria' }), { ok: true, value: { op: 'delete', key: 'Syria' } });
  assert.equal(parseRecordOp({ op: 'put', key: 'k'.repeat(128), record: {} }).ok, true);
});

test('parseRecordOp refuses a bad envelope with a detail naming the field', () => {
  const detail = (body: unknown): string => {
    const parsed = parseRecordOp(body);
    assert.ok(!parsed.ok);
    return parsed.detail;
  };
  assert.match(detail(null), /body/);
  assert.match(detail([]), /body/);
  assert.match(detail({ op: 'replace', key: 'a', record: {} }), /op/);
  assert.match(detail({ op: 'put', record: {} }), /key/);
  assert.match(detail({ op: 'put', key: '', record: {} }), /key/);
  assert.match(detail({ op: 'delete', key: 'k'.repeat(129) }), /key/);
  assert.match(detail({ op: 'delete', key: 7 }), /key/);
  assert.match(detail({ op: 'put', key: 'a' }), /record/);
  assert.match(detail({ op: 'put', key: 'a', record: [1] }), /record/);
  assert.match(detail({ op: 'put', key: 'a', record: null }), /record/);
});

test('a put is read back by all, sorted by key, and streamed as { op, key }', () =>
  withDb(async (db) => {
    const def = createRecordItem(SPEC);
    assert.deepEqual([...def.senders], ['admin']);
    const events: ChangeEvent[] = [];
    assert.equal((await send(db, def, { op: 'put', key: 'b', record: { n: 2 } }, events)).status, 200);
    assert.equal((await send(db, def, { op: 'put', key: 'a', record: { n: 1 } }, events)).status, 200);
    assert.equal((await send(db, def, { op: 'put', key: 'b', record: { n: 3 } }, events)).status, 200);
    assert.deepEqual(
      events.map((e) => e.payload),
      [
        { op: 'put', key: 'b' },
        { op: 'put', key: 'a' },
        { op: 'put', key: 'b' },
      ],
    );
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [
      { key: 'a', record: { n: 1 } },
      { key: 'b', record: { n: 3 } },
    ]);
    assert.equal(await table.has(db, 'a'), true);
    assert.equal(await table.has(db, 'z'), false);
  }));

test('an empty collection reads OK []', () =>
  withDb(async (db) => {
    const def = createRecordItem(SPEC);
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, []);
  }));

test('a bad record is 400 invalid body with the validator detail', () =>
  withDb(async (db) => {
    const def = createRecordItem(SPEC);
    assert.deepEqual(await send(db, def, { op: 'put', key: 'a', record: { n: 'x' } }), {
      status: 400,
      error: 'invalid body',
      detail: 'n must be a number',
    });
  }));

test('a delete removes the record; a delete of an unknown key is 404 with notFound', () =>
  withDb(async (db) => {
    const def = createRecordItem(SPEC);
    await send(db, def, { op: 'put', key: 'a', record: { n: 1 } });
    const events: ChangeEvent[] = [];
    assert.equal((await send(db, def, { op: 'delete', key: 'a' }, events)).status, 200);
    assert.deepEqual(events[0]?.payload, { op: 'delete', key: 'a' });
    assert.deepEqual(await send(db, def, { op: 'delete', key: 'a' }), { status: 404, error: 'Thing not found' });
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, []);
  }));

test('a rules refusal is 409 and writes nothing', () =>
  withDb(async (db) => {
    const def = createRecordItem({
      ...SPEC,
      rules: (_tx, op) => {
        if (op.op === 'delete') throw new DomainRefusal(409, 'Thing is in use');
        return Promise.resolve();
      },
    });
    await send(db, def, { op: 'put', key: 'a', record: { n: 1 } });
    assert.deepEqual(await send(db, def, { op: 'delete', key: 'a' }), { status: 409, error: 'Thing is in use' });
    assert.equal(await table.has(db, 'a'), true);
  }));

test('parseRecordOp takes an expect on a put; an unknown expect is a 400', () =>
  withDb(async (db) => {
    assert.deepEqual(parseRecordOp({ op: 'put', key: 'a', record: {}, expect: 'absent' }), {
      ok: true,
      value: { op: 'put', key: 'a', record: {}, expect: 'absent' },
    });
    const parsed = parseRecordOp({ op: 'put', key: 'a', record: {}, expect: 'maybe' });
    assert.deepEqual(parsed, { ok: false, detail: "expect must be 'absent' or 'present'" });
    const def = createRecordItem(SPEC);
    assert.deepEqual(await send(db, def, { op: 'put', key: 'a', record: { n: 1 }, expect: 'maybe' }), {
      status: 400,
      error: 'invalid body',
      detail: "expect must be 'absent' or 'present'",
    });
  }));

test('put with expect absent refuses an existing key with 409 <exists>', () =>
  withDb(async (db) => {
    const def = createRecordItem(SPEC);
    assert.equal((await send(db, def, { op: 'put', key: 'a', record: { n: 1 }, expect: 'absent' })).status, 200);
    assert.deepEqual(await send(db, def, { op: 'put', key: 'a', record: { n: 2 }, expect: 'absent' }), {
      status: 409,
      error: 'Thing already exists',
    });
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'a', record: { n: 1 } }]);
  }));

test('put with expect present refuses a missing key with 404 <notFound>', () =>
  withDb(async (db) => {
    const def = createRecordItem(SPEC);
    assert.deepEqual(await send(db, def, { op: 'put', key: 'a', record: { n: 1 }, expect: 'present' }), {
      status: 404,
      error: 'Thing not found',
    });
    assert.equal(await table.has(db, 'a'), false);
    await send(db, def, { op: 'put', key: 'a', record: { n: 1 } });
    assert.equal((await send(db, def, { op: 'put', key: 'a', record: { n: 2 }, expect: 'present' })).status, 200);
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'a', record: { n: 2 } }]);
  }));

test('put without expect still upserts', () =>
  withDb(async (db) => {
    const def = createRecordItem(SPEC);
    assert.equal((await send(db, def, { op: 'put', key: 'a', record: { n: 1 } })).status, 200);
    assert.equal((await send(db, def, { op: 'put', key: 'a', record: { n: 2 } })).status, 200);
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'a', record: { n: 2 } }]);
  }));

test('stamp sees the actor and its result is stored', () =>
  withDb(async (db) => {
    const seen: Actor[] = [];
    const def = createRecordItem({
      ...SPEC,
      stamp: (record, ctx) => {
        seen.push(ctx.actor);
        return { ...record, by: ctx.actor.name };
      },
    });
    const viper = { sub: 'u-1', name: 'Viper' };
    assert.equal((await send(db, def, { op: 'put', key: 'a', record: { n: 1 } }, [], viper)).status, 200);
    assert.deepEqual(seen, [viper]);
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'a', record: { n: 1, by: 'Viper' } }]);
  }));

test('senders defaults to admin and takes a list', () =>
  withDb(async (db) => {
    assert.deepEqual([...createRecordItem(SPEC).senders], ['admin']);
    const def = createRecordItem({ ...SPEC, senders: new Set(['admin', 'sourcedcs-web']) });
    assert.deepEqual([...def.senders].sort(), ['admin', 'sourcedcs-web']);
    const put = { op: 'put', key: 'a', record: { n: 1 } };
    assert.equal((await send(db, def, put, [], ACTOR, 'sourcedcs-web')).status, 200);
    assert.equal((await send(db, def, put, [], ACTOR, 'crc-sync')).status, 403);
  }));

const versionedTable = createRecordTable('sot_test', 'versioned', { versioned: true });

async function withVersioned(fn: (db: Db, def: ItemDef) => Promise<void>): Promise<void> {
  await withDb(async (db) => {
    await db.query(
      'create table sot_test.versioned (key text primary key, record jsonb not null, version int not null default 1)',
    );
    await fn(db, createRecordItem({ ...SPEC, table: versionedTable }));
  });
}

test('versions count up from 1, in the result and in the read', () =>
  withVersioned(async (db, def) => {
    const put = (n: number, expect?: unknown) =>
      send(db, def, { op: 'put', key: 'a', record: { n }, ...(expect === undefined ? {} : { expect }) });
    assert.deepEqual(await put(1, 'absent'), { status: 200, seq: 1, result: { version: 1 } });
    assert.deepEqual(await put(2, { version: 1 }), { status: 200, seq: 2, result: { version: 2 } });
    assert.deepEqual(await put(3), { status: 200, seq: 3, result: { version: 3 } });
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'a', record: { n: 3 }, version: 3 }]);
  }));

test('a put or delete with an older version is 409, of a missing key 404, and changes nothing', () =>
  withVersioned(async (db, def) => {
    await send(db, def, { op: 'put', key: 'a', record: { n: 1 } });
    await send(db, def, { op: 'put', key: 'a', record: { n: 2 } });
    const old = { version: 1 };
    const stale = { status: 409, error: 'Changed meanwhile' };
    assert.deepEqual(await send(db, def, { op: 'put', key: 'a', record: { n: 9 }, expect: old }), stale);
    assert.deepEqual(await send(db, def, { op: 'delete', key: 'a', expect: old }), stale);
    const missing = { status: 404, error: 'Thing not found' };
    assert.deepEqual(await send(db, def, { op: 'put', key: 'b', record: { n: 9 }, expect: old }), missing);
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'a', record: { n: 2 }, version: 2 }]);
    assert.equal((await send(db, def, { op: 'delete', key: 'a', expect: { version: 2 } })).status, 200);
  }));

test('a version that is no positive integer is 400, and so is any version on an unversioned item', () =>
  withVersioned(async (db, def) => {
    for (const version of [0, 1.5, '1', null]) {
      for (const op of ['put', 'delete']) {
        const reply = await send(db, def, { op, key: 'a', record: { n: 1 }, expect: { version } });
        assert.deepEqual(reply, {
          status: 400,
          error: 'invalid body',
          detail: 'expect.version must be a positive integer',
        });
      }
    }
    const plain = createRecordItem(SPEC);
    for (const op of ['put', 'delete']) {
      const reply = await send(db, plain, { op, key: 'a', record: { n: 1 }, expect: { version: 1 } });
      assert.equal(reply.status, 400, op);
    }
  }));
