// The shape every record domain shares (DES-SSOT-P05 §5.1): one item, `all`, sent by app admin only. A change puts
// or deletes one record by key; the event carries { op, key }, never the record; a read answers every record as
// { key, record }, sorted by key, asOf now (OK [] when there are none). The domain gives the record check and,
// optionally, its cross-record rules, which run in the change transaction and refuse with a 409.

import { ok } from '../answer.ts';
import type { Db } from '../db/db.ts';
import { DomainRefusal } from '../domain-refusal.ts';
import type { ItemDef } from './registry.ts';

export const MAX_KEY_LENGTH = 128;

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

export type RecordOp<R = Record<string, unknown>> =
  { op: 'put'; key: string; record: R } | { op: 'delete'; key: string };

export type RecordRow = { key: string; record: unknown };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The envelope only: the record's own fields are the domain's check. Other body fields are ignored.
export function parseRecordOp(body: unknown): Checked<RecordOp> {
  if (!isObject(body)) return { ok: false, detail: 'body must be an object' };
  if (body.op !== 'put' && body.op !== 'delete') return { ok: false, detail: "op must be 'put' or 'delete'" };
  const { key } = body;
  if (typeof key !== 'string' || key === '' || key.length > MAX_KEY_LENGTH) {
    return { ok: false, detail: `key must be a non-empty string of at most ${String(MAX_KEY_LENGTH)} characters` };
  }
  if (body.op === 'delete') return { ok: true, value: { op: 'delete', key } };
  if (!isObject(body.record)) return { ok: false, detail: 'record must be an object' };
  return { ok: true, value: { op: 'put', key, record: body.record } };
}

export type RecordTable = {
  all(db: Db): Promise<RecordRow[]>;
  has(tx: Db, key: string): Promise<boolean>;
  put(tx: Db, key: string, record: unknown): Promise<void>;
  // Answers whether the key was there.
  delete(tx: Db, key: string): Promise<boolean>;
};

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

// A table of (key text primary key, record jsonb not null), made by the domain's migration. Keys sort bytewise
// (collate "C"), so the order is the same on every database.
export function createRecordTable(schema: string, table: string): RecordTable {
  if (!IDENTIFIER.test(schema) || !IDENTIFIER.test(table)) {
    throw new Error(`a record table is named by plain identifiers, got ${schema}.${table}`);
  }
  const name = `${schema}.${table}`;
  return {
    async all(db) {
      const { rows } = await db.query<RecordRow>(`select key, record from ${name} order by key collate "C"`);
      return rows.map((row) => ({ key: row.key, record: row.record }));
    },
    async has(tx, key) {
      const { rows } = await tx.query(`select 1 from ${name} where key = $1`, [key]);
      return rows.length > 0;
    },
    async put(tx, key, record) {
      await tx.query(
        `insert into ${name} (key, record) values ($1, $2::jsonb) on conflict (key) do update set record = excluded.record`,
        [key, JSON.stringify(record)],
      );
    },
    async delete(tx, key) {
      const { rows } = await tx.query(`delete from ${name} where key = $1 returning key`, [key]);
      return rows.length > 0;
    },
  };
}

export type RecordItemSpec<R> = {
  table: RecordTable;
  /** The 404 text for a delete of a key that is not there, '<Thing> not found'. */
  notFound: string;
  validateRecord(key: string, record: Record<string, unknown>): Checked<R>;
  /** Cross-record rules, in the change transaction before the write. They refuse with DomainRefusal(409, …). */
  rules?(tx: Db, op: RecordOp<R>): Promise<void>;
};

const ADMIN_ONLY: ReadonlySet<string> = new Set(['admin']);

export function createRecordItem<R>(spec: RecordItemSpec<R>): ItemDef {
  return {
    senders: ADMIN_ONLY,
    validate(body) {
      const parsed = parseRecordOp(body);
      if (!parsed.ok || parsed.value.op === 'delete') return parsed;
      const { key, record } = parsed.value;
      const checked = spec.validateRecord(key, record);
      return checked.ok ? { ok: true, value: { op: 'put', key, record: checked.value } } : checked;
    },
    async apply(tx, value) {
      const op = value as RecordOp<R>;
      await spec.rules?.(tx, op);
      if (op.op === 'put') await spec.table.put(tx, op.key, op.record);
      else if (!(await spec.table.delete(tx, op.key))) throw new DomainRefusal(404, spec.notFound);
      return { payload: { op: op.op, key: op.key } };
    },
    async read(db) {
      return ok(await spec.table.all(db), new Date());
    },
  };
}
