// The shape every record domain shares (DES-SSOT-P05 §5.1): one item, `all`, sent by app admin unless the domain
// names other senders. A change puts or deletes one record by key; a put may carry `expect` ('absent': create only,
// 409; 'present': change only, 404). A versioned table counts each record's changes: its reads and puts answer the
// `version`, and a put or delete with `expect: { version }` is refused (409) when another change came first. The event carries { op, key }, never the record; a read answers every record as
// { key, record }, sorted by key, asOf now (OK [] when there are none). The domain gives the record check and,
// optionally, its cross-record rules, which run in the change transaction and refuse with a 409, and a stamp, which
// adds what the sender may not send (who set it) after the rules, before the write (DES-SSOT-P05-FREQ).

import { ok } from '../answer.ts';
import type { Db } from '../db/db.ts';
import { DomainRefusal } from '../domain-refusal.ts';
import type { ApplyContext, ItemDef } from './registry.ts';

export const MAX_KEY_LENGTH = 128;

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

export type Expect = 'absent' | 'present' | { version: number };

export type RecordOp<R = Record<string, unknown>> =
  { op: 'put'; key: string; record: R; expect?: Expect } | { op: 'delete'; key: string; expect?: { version: number } };

export type RecordRow = { key: string; record: unknown; version?: number };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const NO_VERSION = { ok: false, detail: 'expect.version must be a positive integer' } as const;

function parseVersion(expect: Record<string, unknown>): { version: number } | null {
  const { version } = expect;
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 ? { version } : null;
}

// The envelope only: the record's own fields are the domain's check. Other body fields are ignored.
export function parseRecordOp(body: unknown): Checked<RecordOp> {
  if (!isObject(body)) return { ok: false, detail: 'body must be an object' };
  if (body.op !== 'put' && body.op !== 'delete') return { ok: false, detail: "op must be 'put' or 'delete'" };
  const { key } = body;
  if (typeof key !== 'string' || key === '' || key.length > MAX_KEY_LENGTH) {
    return { ok: false, detail: `key must be a non-empty string of at most ${String(MAX_KEY_LENGTH)} characters` };
  }
  const { expect } = body;
  const version = isObject(expect) ? parseVersion(expect) : undefined;
  if (body.op === 'delete') {
    if (version === null) return NO_VERSION;
    return { ok: true, value: { op: 'delete', key, ...(version === undefined ? {} : { expect: version }) } };
  }
  if (!isObject(body.record)) return { ok: false, detail: 'record must be an object' };
  if (version === null) return NO_VERSION;
  if (version !== undefined) return { ok: true, value: { op: 'put', key, record: body.record, expect: version } };
  if (expect === undefined) return { ok: true, value: { op: 'put', key, record: body.record } };
  if (expect !== 'absent' && expect !== 'present') {
    return { ok: false, detail: "expect must be 'absent' or 'present'" };
  }
  return { ok: true, value: { op: 'put', key, record: body.record, expect } };
}

export type RecordTable = {
  versioned: boolean;
  all(db: Db): Promise<RecordRow[]>;
  has(tx: Db, key: string): Promise<boolean>;
  // Answers the record's new version; null in a table without versions.
  put(tx: Db, key: string, record: unknown): Promise<number | null>;
  // The record's version, locked until the transaction ends; null when the key is not there.
  versionOf(tx: Db, key: string): Promise<number | null>;
  // Answers whether the key was there.
  delete(tx: Db, key: string): Promise<boolean>;
};

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

// A table of (key text primary key, record jsonb not null), made by the domain's migration; a versioned one also has
// `version int not null default 1`. Keys sort bytewise
// (collate "C"), so the order is the same on every database.
export function createRecordTable(
  schema: string,
  table: string,
  { versioned = false }: { versioned?: boolean } = {},
): RecordTable {
  if (!IDENTIFIER.test(schema) || !IDENTIFIER.test(table)) {
    throw new Error(`a record table is named by plain identifiers, got ${schema}.${table}`);
  }
  const name = `${schema}.${table}`;
  const columns = versioned ? 'key, record, version' : 'key, record';
  return {
    versioned,
    async all(db) {
      const { rows } = await db.query<RecordRow>(`select ${columns} from ${name} order by key collate "C"`);
      return rows.map(({ key, record, version }) => ({ key, record, ...(version === undefined ? {} : { version }) }));
    },
    async has(tx, key) {
      const { rows } = await tx.query(`select 1 from ${name} where key = $1`, [key]);
      return rows.length > 0;
    },
    async put(tx, key, record) {
      const { rows } = await tx.query<{ version: number }>(
        `insert into ${name} as r (key, record) values ($1, $2::jsonb) on conflict (key) ` +
          `do update set record = excluded.record${versioned ? ', version = r.version + 1 returning version' : ''}`,
        [key, JSON.stringify(record)],
      );
      return rows[0]?.version ?? null;
    },
    async versionOf(tx, key) {
      const { rows } = await tx.query<{ version: number }>(`select version from ${name} where key = $1 for update`, [
        key,
      ]);
      return rows[0]?.version ?? null;
    },
    async delete(tx, key) {
      const { rows } = await tx.query(`delete from ${name} where key = $1 returning key`, [key]);
      return rows.length > 0;
    },
  };
}

export type RecordItemSpec<R, S = R> = {
  table: RecordTable;
  /** App ids allowed to send changes; app admin when not given. */
  senders?: ReadonlySet<string>;
  /** The 404 text for a delete, or a put with expect 'present', of a key that is not there, '<Thing> not found'. */
  notFound: string;
  /** The 409 text for a put with expect 'absent' of a key that is there, '<Thing> already exists'. */
  exists: string;
  validateRecord(key: string, record: Record<string, unknown>): Checked<R>;
  /** Cross-record rules, in the change transaction before the write. They refuse with DomainRefusal(409, …). */
  rules?(tx: Db, op: RecordOp<R>): Promise<void>;
  /** What is stored for a put: the checked record with what the SOT adds to it (S, the stored shape). After the
   *  rules, before the write. */
  stamp?(record: R, ctx: ApplyContext): S;
};

const CHANGED_MEANWHILE = 'Changed meanwhile';
const ADMIN_ONLY: ReadonlySet<string> = new Set(['admin']);

export function createRecordItem<R, S = R>(spec: RecordItemSpec<R, S>): ItemDef {
  return {
    senders: spec.senders ?? ADMIN_ONLY,
    validate(body) {
      const parsed = parseRecordOp(body);
      if (!parsed.ok) return parsed;
      if (typeof parsed.value.expect === 'object' && !spec.table.versioned) {
        return { ok: false, detail: 'this item has no versions to expect' };
      }
      if (parsed.value.op === 'delete') return parsed;
      const { key, record } = parsed.value;
      const checked = spec.validateRecord(key, record);
      if (!checked.ok) return checked;
      const op: RecordOp<R> = { op: 'put', key, record: checked.value };
      if (parsed.value.expect !== undefined) op.expect = parsed.value.expect;
      return { ok: true, value: op };
    },
    async apply(tx, value, ctx) {
      const op = value as RecordOp<R>;
      // recordChange holds the topic's row lock, so no other change to this item runs between this check and the
      // write: the precondition cannot race.
      if (typeof op.expect === 'object') {
        const version = await spec.table.versionOf(tx, op.key);
        if (version === null) throw new DomainRefusal(404, spec.notFound);
        if (version !== op.expect.version) throw new DomainRefusal(409, CHANGED_MEANWHILE);
      } else if (op.op === 'put' && op.expect !== undefined) {
        const there = await spec.table.has(tx, op.key);
        if (op.expect === 'absent' && there) throw new DomainRefusal(409, spec.exists);
        if (op.expect === 'present' && !there) throw new DomainRefusal(404, spec.notFound);
      }
      await spec.rules?.(tx, op);
      const payload = { op: op.op, key: op.key };
      if (op.op === 'put') {
        const record = spec.stamp === undefined ? op.record : spec.stamp(op.record, ctx);
        const version = await spec.table.put(tx, op.key, record);
        return version === null ? { payload } : { payload, result: { version } };
      }
      if (!(await spec.table.delete(tx, op.key))) throw new DomainRefusal(404, spec.notFound);
      return { payload };
    },
    async read(db) {
      return ok(await spec.table.all(db), new Date());
    },
  };
}
