// Marks every error that comes from the database, so the HTTP layer answers it 503 DB_UNAVAILABLE and any other
// error 500. databaseErrors(db) wraps a Db: a failed query, a failed connect/BEGIN/COMMIT become a DatabaseError;
// an error the transaction's own callback throws passes through unchanged (a DatabaseError if a query threw it).

import type { Db } from './db.ts';

export class DatabaseError extends Error {
  constructor(cause: unknown) {
    super(`database error: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'DatabaseError';
  }
}

const mark = (error: unknown): DatabaseError => (error instanceof DatabaseError ? error : new DatabaseError(error));

export function databaseErrors(db: Db): Db {
  return {
    // R is the caller's row type, as in Db.query: nothing checks it at run time.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
    query<R>(sql: string, params?: unknown[]) {
      return db.query<R>(sql, params).catch((error: unknown) => {
        throw mark(error);
      });
    },
    async transaction(fn) {
      // A property, not a let: the callback sets it, which a let's narrowing would not see.
      const from = { fn: false };
      try {
        return await db.transaction(async (tx) => {
          try {
            return await fn(databaseErrors(tx));
          } catch (error) {
            from.fn = true;
            throw error;
          }
        });
      } catch (error) {
        throw from.fn ? error : mark(error);
      }
    },
    close: () => db.close(),
  };
}
