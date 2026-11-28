import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { topicOf } from '../src/domains/registry.ts';
import { createNotesTable, noteItem } from './helpers/fake-domain.ts';
import {
  ACTOR,
  assertConcurrentSendsGetDistinctSeqs,
  assertFailureHalfwayLeavesNothing,
  count,
  eventSeqs,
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
