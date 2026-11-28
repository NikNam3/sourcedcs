import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPgliteDb } from '../src/db/pglite.ts';
import { migrate } from '../src/db/migrate.ts';

test('a transaction whose callback throws rolls back its writes and rethrows', async () => {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.query("insert into sot_core.audit (app, item, change) values ('test', 'x', '{}')");
        throw new Error('boom');
      }),
      /boom/,
    );
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from sot_core.audit');
    assert.deepEqual(rows, [{ n: 0 }]);
  } finally {
    await db.close();
  }
});

test('a transaction whose callback succeeds commits and returns its value', async () => {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const value = await db.transaction(async (tx) => {
      await tx.query('insert into sot_core.audit (app, item, change) values ($1, $2, $3)', ['test', 'x', { a: 1 }]);
      return 42;
    });
    assert.equal(value, 42);
    const { rows } = await db.query<{ change: unknown }>('select change from sot_core.audit');
    assert.deepEqual(rows, [{ change: { a: 1 } }]);
  } finally {
    await db.close();
  }
});
