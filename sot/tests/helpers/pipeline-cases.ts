// Pipeline cases that run both on PGlite (changes.test.ts) and on real Postgres (pg-integration.test.ts).
// Each expects a migrated database with the notes table and no change sent yet.

import assert from 'node:assert/strict';

import { submitChange } from '../../src/changes.ts';
import type { Db } from '../../src/db/db.ts';
import type { ItemDef } from '../../src/domains/registry.ts';
import { noteItem } from './fake-domain.ts';

export const ACTOR = { sub: 'u-1', name: 'Viper' };
export const QUIET_HUB = { publish: () => undefined };

export function sendNote(db: Db, text: string, app = 'writer', def: ItemDef = noteItem) {
  return submitChange(db, { domain: 'test', item: 'note', def, app, actor: ACTOR, body: { text }, hub: QUIET_HUB });
}

export async function count(db: Db, table: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from ${table}`);
  return rows[0]?.n ?? -1;
}

export async function topicSeq(db: Db): Promise<number | null> {
  const { rows } = await db.query<{ seq: string }>(
    "select seq::text as seq from sot_core.topics where topic = 'test.note'",
  );
  return rows[0] === undefined ? null : Number(rows[0].seq);
}

export async function eventSeqs(db: Db): Promise<number[]> {
  const { rows } = await db.query<{ seq: string }>(
    "select seq::text as seq from sot_core.events where topic = 'test.note' order by events.seq",
  );
  return rows.map((row) => Number(row.seq));
}

// An apply that throws after writing its row: nothing of the change may remain.
export async function assertFailureHalfwayLeavesNothing(db: Db): Promise<void> {
  assert.deepEqual(await sendNote(db, 'first'), { status: 200, seq: 1 });
  const throwing: ItemDef = {
    ...noteItem,
    async apply(tx, value, ctx) {
      await noteItem.apply(tx, value, ctx);
      throw new Error('apply failed halfway');
    },
  };
  await assert.rejects(sendNote(db, 'second', 'writer', throwing), /apply failed halfway/);
  const { rows } = await db.query<{ text: string }>('select text from sot_test.notes');
  assert.deepEqual(rows, [{ text: 'first' }]);
  assert.deepEqual(await eventSeqs(db), [1]);
  assert.equal(await count(db, 'sot_core.audit'), 1);
  assert.equal(await topicSeq(db), 1);
}

// 20 sends at once on one topic get the seqs 1..20, none missing, none repeated.
export async function assertConcurrentSendsGetDistinctSeqs(db: Db): Promise<void> {
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => sendNote(db, `note ${String(i)}`)));
  const seqs = results.map((result) => {
    assert.equal(result.status, 200);
    return 'seq' in result ? result.seq : -1;
  });
  assert.deepEqual(
    seqs.sort((a, b) => a - b),
    Array.from({ length: 20 }, (_, i) => i + 1),
  );
  assert.deepEqual(
    await eventSeqs(db),
    Array.from({ length: 20 }, (_, i) => i + 1),
  );
  assert.equal(await topicSeq(db), 20);
}
