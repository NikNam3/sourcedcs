import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pgDb, type PgPool } from '../src/db/pg.ts';

type Call = { sql: string };

function fakePool(answer: (sql: string) => unknown): { pool: PgPool; calls: Call[]; released: unknown[] } {
  const calls: Call[] = [];
  const released: unknown[] = [];
  const query = async (sql: string): Promise<never> => {
    await Promise.resolve();
    calls.push({ sql });
    return answer(sql) as never;
  };
  const pool = {
    query,
    connect: () =>
      Promise.resolve({
        query,
        release: (error?: Error | boolean) => {
          released.push(error);
        },
      }),
    end: () => Promise.resolve(),
  } as unknown as PgPool;
  return { pool, calls, released };
}

test('a multi-statement query answers the last statement rows', async () => {
  const { pool } = fakePool(() => [{ rows: [{ a: 1 }] }, { rows: [{ b: 2 }] }]);
  assert.deepEqual((await pgDb(pool).query('select 1; select 2')).rows, [{ b: 2 }]);
});

test('a single-statement query answers its rows', async () => {
  const { pool } = fakePool(() => ({ rows: [{ a: 1 }] }));
  assert.deepEqual((await pgDb(pool).query('select $1', [1])).rows, [{ a: 1 }]);
});

test('a transaction commits and returns the client to the pool', async () => {
  const { pool, calls, released } = fakePool(() => ({ rows: [] }));
  assert.equal(await pgDb(pool).transaction(() => Promise.resolve(7)), 7);
  assert.deepEqual(
    calls.map((c) => c.sql),
    ['BEGIN', 'COMMIT'],
  );
  assert.deepEqual(released, [undefined]);
});

test('a failing transaction rolls back, releases the client and rethrows', async () => {
  const { pool, calls, released } = fakePool(() => ({ rows: [] }));
  await assert.rejects(
    pgDb(pool).transaction(() => Promise.reject(new Error('boom'))),
    /boom/,
  );
  assert.deepEqual(
    calls.map((c) => c.sql),
    ['BEGIN', 'ROLLBACK'],
  );
  assert.deepEqual(released, [undefined]);
});

test('when ROLLBACK fails the client is destroyed and the original error rethrown', async () => {
  const rollbackError = new Error('connection lost');
  const { pool, released } = fakePool((sql) => {
    if (sql === 'ROLLBACK') throw rollbackError;
    return { rows: [] };
  });
  await assert.rejects(
    pgDb(pool).transaction(() => Promise.reject(new Error('boom'))),
    /boom/,
  );
  assert.deepEqual(released, [rollbackError]);
});
