// The production Db: a pg.Pool of at most 5 connections.

import pg from 'pg';

import type { Db, Row } from './db.ts';

const CONNECT_TIMEOUT_MS = 3000;

type Queryable = Pick<pg.Pool, 'query'>;

export function createPgDb(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  // An idle client that loses its connection emits 'error' on the pool; without a listener that kills the process.
  pool.on('error', (error) => {
    console.error(`postgres: idle connection lost: ${error.message}`);
  });
  return {
    query: (sql, params) => runQuery(pool, sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      const tx = joinedTransaction(client);
      try {
        await client.query('BEGIN');
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

function joinedTransaction(client: pg.PoolClient): Db {
  const tx: Db = {
    query: (sql, params) => runQuery(client, sql, params),
    transaction: (fn) => fn(tx),
    close: () => Promise.reject(new Error('close() is not allowed inside a transaction')),
  };
  return tx;
}

// R is the caller's row type, as in Db.query: nothing checks it at run time.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
async function runQuery<R>(target: Queryable, sql: string, params?: unknown[]): Promise<{ rows: R[] }> {
  const result = await target.query<Row>(sql, params);
  return { rows: result.rows as R[] };
}
