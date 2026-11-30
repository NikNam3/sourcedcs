// A test domain `test` with one item `note`: app `writer` sends `{ text: string }`, stored in sot_test.notes.
// Its read answers NONE NO_NOTE until the first write.

import { none, ok } from '../../src/answer.ts';
import type { Db } from '../../src/db/db.ts';
import type { Domain, ItemDef } from '../../src/domains/registry.ts';

export async function createNotesTable(db: Db): Promise<void> {
  await db.query(
    'create schema if not exists sot_test; ' +
      'create table if not exists sot_test.notes ' +
      '(id int primary key, text text not null, at timestamptz not null default now());',
  );
}

export const noteItem: ItemDef = {
  senders: new Set(['writer']),
  validate(body) {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return { ok: false, detail: 'body must be an object' };
    }
    const { text } = body as Record<string, unknown>;
    if (typeof text !== 'string') return { ok: false, detail: 'text must be a string' };
    return { ok: true, value: { text } };
  },
  async apply(tx, value) {
    const { text } = value as { text: string };
    await tx.query(
      'insert into sot_test.notes (id, text) values (1, $1) on conflict (id) do update set text = $1, at = now()',
      [text],
    );
    return { payload: { text } };
  },
  async read(db) {
    const { rows } = await db.query<{ text: string; at: Date }>('select text, at from sot_test.notes where id = 1');
    const row = rows[0];
    return row === undefined ? none('NO_NOTE') : ok({ text: row.text }, new Date(row.at));
  },
};

export const testDomain: Domain = { name: 'test', items: { note: noteItem } };
