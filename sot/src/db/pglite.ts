// An in-memory Db for tests, on PGlite (Postgres compiled to WebAssembly).

import { PGlite, type Transaction } from '@electric-sql/pglite';

import type { Db } from './db.ts';

type Target = Pick<Transaction, 'query' | 'exec'>;

export async function createPgliteDb(): Promise<Db> {
  const pglite = await PGlite.create();
  return {
    query: (sql, params) => runQuery(pglite, sql, params),
    transaction: (fn) => pglite.transaction((t) => fn(joinedTransaction(t))),
    close: () => pglite.close(),
  };
}

function joinedTransaction(t: Transaction): Db {
  const tx: Db = {
    query: (sql, params) => runQuery(t, sql, params),
    transaction: (fn) => fn(tx),
    close: () => Promise.reject(new Error('close() is not allowed inside a transaction')),
  };
  return tx;
}

// Without params, pg uses the simple query protocol (several statements allowed); PGlite's exec is the same.
// R is the caller's row type, as in Db.query: nothing checks it at run time.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
async function runQuery<R>(target: Target, sql: string, params?: unknown[]): Promise<{ rows: R[] }> {
  if (params === undefined) {
    const results = await target.exec(sql);
    return { rows: (results.at(-1)?.rows ?? []) as R[] };
  }
  const result = await target.query<R>(sql, params);
  return { rows: result.rows };
}
