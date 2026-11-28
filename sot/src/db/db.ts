// The database the SOT runs on: Postgres in production (pg.ts), PGlite in tests (pglite.ts).
// A query without params may hold several statements (the simple query protocol); with params, one.

export type Row = Record<string, unknown>;

export interface Db {
  // R is the caller's row type: nothing checks it at run time.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  query<R = Row>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
  // Runs fn in one transaction: committed when fn resolves, rolled back (and the error rethrown) when it rejects.
  // Called on a transaction's own Db, it joins that transaction.
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
