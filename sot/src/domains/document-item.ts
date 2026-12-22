// An item that is one value, replaced whole: `{ op: 'set', value }` from its one sender (record-ops.ts is for lists of
// records by key). The table is (item text primary key, value jsonb, stored_at timestamptz), made by the domain's
// migration. The domain gives the value's check and, optionally, its rules against other data (they refuse with a
// DomainRefusal), a stamp, which adds what the sender may not send, and a view, which adds at a read what the SOT works
// out from other items. The event carries nothing: readers read the answer again. Nothing stored is NONE
// NOTHING_STORED.

import { none, ok } from '../answer.ts';
import type { Db } from '../db/db.ts';
import type { ApplyContext, ItemDef } from './registry.ts';

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

export type DocumentSpec<V, S = V> = {
  table: string;
  item: string;
  sender: string;
  now: () => Date;
  validate(value: unknown): Checked<V>;
  rules?(tx: Db, value: V): Promise<void>;
  stamp?(value: V, ctx: ApplyContext, now: Date): S;
  view?(db: Db, value: S): Promise<unknown>;
};

const TABLE = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/;

export function createDocumentItem<V, S = V>(spec: DocumentSpec<V, S>): ItemDef {
  if (!TABLE.test(spec.table))
    throw new Error(`a document table is named by a schema and a plain name, got ${spec.table}`);
  return {
    senders: new Set([spec.sender]),
    validate(body) {
      if (typeof body !== 'object' || body === null || !('op' in body) || body.op !== 'set' || !('value' in body)) {
        return { ok: false, detail: "body must be { op: 'set', value }" };
      }
      return spec.validate(body.value);
    },
    async apply(tx, checked, ctx) {
      const value = checked as V;
      await spec.rules?.(tx, value);
      const now = spec.now();
      const stored = spec.stamp === undefined ? value : spec.stamp(value, ctx, now);
      await tx.query(
        `insert into ${spec.table} (item, value, stored_at) values ($1, $2::jsonb, $3) ` +
          'on conflict (item) do update set value = excluded.value, stored_at = excluded.stored_at',
        [spec.item, JSON.stringify(stored), now.toISOString()],
      );
      return { payload: {} };
    },
    async read(db) {
      const { rows } = await db.query<{ value: unknown; stored_at: string | Date }>(
        `select value, stored_at from ${spec.table} where item = $1`,
        [spec.item],
      );
      const row = rows[0];
      if (row === undefined) return none('NOTHING_STORED');
      const value = row.value as S;
      return ok(spec.view === undefined ? value : await spec.view(db, value), new Date(row.stored_at));
    },
  };
}
