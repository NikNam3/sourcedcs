// Marks every error that comes from the database, and says whether it means the database is unavailable.
// databaseErrors(db) wraps a Db: a failed query, a failed connect/BEGIN/COMMIT become a DatabaseError; an error
// the transaction's own callback throws passes through unchanged (a DatabaseError if a query threw it).
// Only an unavailable database is 503 DB_UNAVAILABLE; any other database error (a constraint, data or syntax
// error) is a domain or SOT bug, answered 500.

import type { Db } from './db.ts';

// A database that cannot be reached or is going away.
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
]);
const SHUTDOWN_SQLSTATES = new Set(['57P01', '57P02', '57P03']); // admin shutdown, crash shutdown, cannot connect now
const CONNECTION_EXCEPTION_CLASS = '08';
const SQLSTATE = /^[0-9A-Z]{5}$/;
// pg, pg-pool and PGlite raise these without a code.
const UNAVAILABLE_MESSAGES = [
  /^timeout exceeded when trying to connect$/,
  /^Connection terminated/,
  /is not queryable$/,
  /^Cannot use a pool after calling end on the pool$/,
  /^PGlite is closed$/,
];

export class DatabaseError extends Error {
  readonly unavailable: boolean;
  readonly sqlstate: string | null;
  constructor(cause: unknown) {
    super(`database error: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'DatabaseError';
    this.unavailable = isUnavailable(cause);
    this.sqlstate = sqlstateOf(cause);
  }
}

export function sqlstateOf(error: unknown): string | null {
  const code = codeOf(error);
  return code !== null && SQLSTATE.test(code) ? code : null;
}

export function isUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = codeOf(error);
  if (code !== null) {
    if (UNREACHABLE_CODES.has(code) || SHUTDOWN_SQLSTATES.has(code)) return true;
    if (SQLSTATE.test(code) && code.startsWith(CONNECTION_EXCEPTION_CLASS)) return true;
  }
  if (UNAVAILABLE_MESSAGES.some((message) => message.test(error.message))) return true;
  // A connect to a host with several addresses fails with one error per address; pg-pool wraps a timeout.
  if (error instanceof AggregateError) return error.errors.some(isUnavailable);
  return error.cause !== undefined && isUnavailable(error.cause);
}

function codeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : null;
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
