import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recordChange, submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { DomainRefusal } from '../src/domain-refusal.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { topicOf, type ApplyContext } from '../src/domains/registry.ts';
import { createNotesTable, noteItem } from './helpers/fake-domain.ts';
import {
  ACTOR,
  assertConcurrentSendsGetDistinctSeqs,
  assertFailureHalfwayLeavesNothing,
  count,
  eventSeqs,
  QUIET_HUB,
  sendNote,
  topicSeq,
} from './helpers/pipeline-cases.ts';

async function withDb(fn: (db: Db) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await createNotesTable(db);
    await fn(db);
  } finally {
    await db.close();
  }
}

async function assertNothingWritten(db: Db): Promise<void> {
  assert.equal(await count(db, 'sot_test.notes'), 0);
  assert.equal(await count(db, 'sot_core.events'), 0);
  assert.equal(await count(db, 'sot_core.audit'), 0);
  assert.equal(await topicSeq(db), null);
}

test('topicOf names a topic <domain>.<item>', () => {
  assert.equal(topicOf('flight-plans', 'dd1801'), 'flight-plans.dd1801');
});

test('an app that is not a sender gets 403 and nothing is written', () =>
  withDb(async (db) => {
    const result = await sendNote(db, 'hello', 'reader');
    assert.equal(result.status, 403);
    await assertNothingWritten(db);
  }));

test('an invalid body gets 400 with a detail and nothing is written', () =>
  withDb(async (db) => {
    const result = await submitChange(db, {
      domain: 'test',
      item: 'note',
      def: noteItem,
      app: 'writer',
      actor: ACTOR,
      body: { text: 7 },
      hub: QUIET_HUB,
    });
    assert.deepEqual(result, { status: 400, error: 'invalid body', detail: 'text must be a string' });
    await assertNothingWritten(db);
  }));

test('valid sends get seq 1 then 2, with an event and an audit row each', () =>
  withDb(async (db) => {
    assert.deepEqual(await sendNote(db, 'one'), { status: 200, seq: 1 });
    assert.deepEqual(await sendNote(db, 'two'), { status: 200, seq: 2 });
    assert.deepEqual(await eventSeqs(db), [1, 2]);
    const events = await db.query<{ payload: unknown }>(
      "select payload from sot_core.events where topic = 'test.note' order by seq",
    );
    assert.deepEqual(
      events.rows.map((row) => row.payload),
      [{ text: 'one' }, { text: 'two' }],
    );
    const audit = await db.query('select app, actor_sub, actor_name, item, change from sot_core.audit order by id');
    assert.deepEqual(audit.rows, [
      { app: 'writer', actor_sub: 'u-1', actor_name: 'Viper', item: 'test.note', change: { body: { text: 'one' } } },
      { app: 'writer', actor_sub: 'u-1', actor_name: 'Viper', item: 'test.note', change: { body: { text: 'two' } } },
    ]);
    assert.equal(await topicSeq(db), 2);
  }));

test('an apply that throws halfway rolls back the domain row, event, audit and seq', () =>
  withDb(assertFailureHalfwayLeavesNothing));

test('20 concurrent sends on one topic get the seqs 1..20', () => withDb(assertConcurrentSendsGetDistinctSeqs));

test('a topic keeps its last 1000 events: after 1005 sends it holds 6..1005', () =>
  withDb(async (db) => {
    for (let i = 1; i <= 1005; i++) {
      const result = await sendNote(db, `note ${String(i)}`);
      assert.equal(result.status, 200);
    }
    const seqs = await eventSeqs(db);
    assert.equal(seqs.length, 1000);
    assert.equal(seqs[0], 6);
    assert.equal(seqs.at(-1), 1005);
    assert.equal(await topicSeq(db), 1005);
  }));

test('a committed change is published once, after its commit', () =>
  withDb(async (db) => {
    const published: { topic: string; seq: number; payload: unknown; committed: number[] }[] = [];
    const pending: Promise<void>[] = [];
    const hub = {
      publish(topic: string, seq: number, payload: unknown) {
        // Read outside the transaction: a publish inside it would not see its own event yet from here.
        pending.push(
          eventSeqs(db).then((committed) => {
            published.push({ topic, seq, payload, committed });
          }),
        );
      },
    };
    const send = (body: unknown, app = 'writer') =>
      submitChange(db, { domain: 'test', item: 'note', def: noteItem, app, actor: ACTOR, body, hub });
    assert.deepEqual(await send({ text: 'one' }), { status: 200, seq: 1 });
    assert.equal((await send({ text: 1 })).status, 400);
    assert.equal((await send({ text: 'x' }, 'reader')).status, 403);
    await Promise.all(pending);
    assert.deepEqual(published, [{ topic: 'test.note', seq: 1, payload: { text: 'one' }, committed: [1] }]);
  }));

test('a failing change publishes nothing', () =>
  withDb(async (db) => {
    let published = 0;
    const def = {
      ...noteItem,
      apply: () => Promise.reject(new Error('apply failed')),
    };
    const hub = { publish: () => (published += 1) };
    await assert.rejects(
      submitChange(db, { domain: 'test', item: 'note', def, app: 'writer', actor: ACTOR, body: { text: 'a' }, hub }),
      /apply failed/,
    );
    assert.equal(published, 0);
  }));

test('a publish that throws does not fail the committed send, and its message is not logged', () =>
  withDb(async (db) => {
    const hub = {
      publish() {
        throw new Error('hub down: secret-value');
      },
    };
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logged.push(args);
    try {
      const result = await submitChange(db, {
        domain: 'test',
        item: 'note',
        def: noteItem,
        app: 'writer',
        actor: ACTOR,
        body: { text: 'kept' },
        hub,
      });
      assert.deepEqual(result, { status: 200, seq: 1 });
    } finally {
      console.error = original;
    }
    assert.equal(logged.length, 1);
    const line = (logged[0] as unknown[]).map(String).join(' ');
    assert.ok(!line.includes('secret-value'), line);
    assert.match(line, /^publishing test\.note seq 1 failed: Error\n\s+at /);
    assert.deepEqual(await eventSeqs(db), [1]);
  }));

test('recordChange numbers, audits and publishes an internal change', () =>
  withDb(async (db) => {
    const published: { topic: string; seq: number; payload: unknown }[] = [];
    const hub = {
      publish(topic: string, seq: number, payload: unknown) {
        published.push({ topic, seq, payload });
      },
    };
    const record = (text: string) =>
      recordChange(db, {
        topic: 'test.note',
        app: 'sot',
        actor: ACTOR,
        body: { text },
        apply: (tx) => noteItem.apply(tx, { text }, { actor: ACTOR }),
        hub,
      });
    assert.deepEqual(await record('one'), { seq: 1 });
    assert.deepEqual(await record('two'), { seq: 2 });
    const audit = await db.query<{ app: string; item: string }>('select app, item from sot_core.audit order by id');
    assert.deepEqual(audit.rows, [
      { app: 'sot', item: 'test.note' },
      { app: 'sot', item: 'test.note' },
    ]);
    assert.deepEqual(
      published.map((event) => event.seq),
      [1, 2],
    );
    assert.deepEqual(published[0], { topic: 'test.note', seq: 1, payload: { text: 'one' } });
  }));

test('a DomainRefusal in apply rolls back and returns its status', (t) =>
  withDb(async (db) => {
    const logged = t.mock.method(console, 'error', () => undefined);
    let published = 0;
    const hub = { publish: () => (published += 1) };
    const def = {
      ...noteItem,
      async apply(tx: Db, value: unknown, ctx: ApplyContext) {
        await noteItem.apply(tx, value, ctx);
        throw new DomainRefusal(409, 'note already taken');
      },
    };
    const result = await submitChange(db, {
      domain: 'test',
      item: 'note',
      def,
      app: 'writer',
      actor: ACTOR,
      body: { text: 'a' },
      hub,
    });
    assert.deepEqual(result, { status: 409, error: 'note already taken' });
    await assertNothingWritten(db);
    assert.equal(published, 0);
    assert.equal(logged.mock.callCount(), 0);
  }));

test('a refusal names the booking in the way, and may be a 400', () =>
  withDb(async (db) => {
    const refusedWith = (refusal: DomainRefusal) =>
      submitChange(db, {
        domain: 'test',
        item: 'note',
        def: { ...noteItem, apply: () => Promise.reject(refusal) },
        app: 'writer',
        actor: ACTOR,
        body: { text: 'a' },
        hub: { publish: () => undefined },
      });
    assert.deepEqual(await refusedWith(new DomainRefusal(409, 'Already booked', { id: 7 })), {
      status: 409,
      error: 'Already booked',
      conflict: { id: 7 },
    });
    assert.deepEqual(await refusedWith(new DomainRefusal(400, 'too high')), { status: 400, error: 'too high' });
    await assertNothingWritten(db);
  }));

test('a result reaches the sender', () =>
  withDb(async (db) => {
    const published: unknown[] = [];
    const hub = { publish: (_topic: string, _seq: number, payload: unknown) => published.push(payload) };
    const def = {
      ...noteItem,
      async apply(tx: Db, value: unknown, ctx: ApplyContext) {
        const { payload } = await noteItem.apply(tx, value, ctx);
        return { payload, result: { id: 7 } };
      },
    };
    const result = await submitChange(db, {
      domain: 'test',
      item: 'note',
      def,
      app: 'writer',
      actor: ACTOR,
      body: { text: 'a' },
      hub,
    });
    assert.deepEqual(result, { status: 200, seq: 1, result: { id: 7 } });
    assert.deepEqual(published, [{ text: 'a' }]);
  }));

test('apply receives the sending actor', () =>
  withDb(async (db) => {
    const seen: unknown[] = [];
    const def = {
      ...noteItem,
      async apply(tx: Db, value: unknown, ctx: ApplyContext) {
        seen.push(ctx);
        return noteItem.apply(tx, value, ctx);
      },
    };
    const result = await submitChange(db, {
      domain: 'test',
      item: 'note',
      def,
      app: 'writer',
      actor: ACTOR,
      body: { text: 'a' },
      hub: QUIET_HUB,
    });
    assert.equal(result.status, 200);
    assert.deepEqual(seen, [{ actor: ACTOR }]);
  }));
