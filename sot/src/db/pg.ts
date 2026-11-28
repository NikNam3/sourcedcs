// The production Db: a pg.Pool of at most 5 connections.

import pg from 'pg';

import type { Db, Row } from './db.ts';

const CONNECT_TIMEOUT_MS = 3000;

type Queryable = Pick<pg.Pool, 'query'>;
// The part of a pg.Pool the Db uses; tests drive it with a fake.
export type PgPool = Queryable & { connect(): Promise<Pick<pg.PoolClient, 'query' | 'release'>>; end(): Promise<void> };

export function createPgDb(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  // An idle client that loses its connection emits 'error' on the pool; without a listener that kills the process.
  pool.on('error', (error) => {
    console.error(`postgres: idle connection lost: ${error.message}`);
  });
  return pgDb(pool);
}

export function pgDb(pool: PgPool): Db {
  return {
    query: (sql, params) => runQuery(pool, sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      const tx = joinedTransaction(client);
      try {
        await client.query('BEGIN');
        const result = await fn(tx);
        await client.query('COMMIT');
        client.release();
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
          client.release();
        } catch (rollbackError) {
          // A client whose ROLLBACK failed is in an unknown state: destroy it rather than return it to the pool.
          client.release(rollbackError instanceof Error ? rollbackError : true);
        }
        throw error;
      }
    },
    close: () => pool.end(),
  };
}

function joinedTransaction(client: Queryable): Db {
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
  // A query holding several statements answers one result per statement; its rows are the last one's.
  const result: unknown = await target.query<Row>(sql, params);
  const last = (Array.isArray(result) ? result.at(-1) : result) as pg.QueryResult<Row> | undefined;
  return { rows: (last?.rows ?? []) as R[] };
}
