// The airfields domain's table, in its own file so the theaters delete rule can count from it without importing
// the domain.

import type { Db } from '../../db/db.ts';
import { createRecordTable, type RecordRow } from '../record-ops.ts';

export const airfieldsTable = createRecordTable('sot_airfields', 'airfields');

// The airfields of one theater, sorted by key, without the one keyed `except` (the row a put replaces).
export async function airfieldsOf(tx: Db, theater: string, except?: string): Promise<RecordRow[]> {
  const { rows } = await tx.query<RecordRow>(
    `select key, record from sot_airfields.airfields where record->>'theater' = $1 and key <> $2 order by key collate "C"`,
    [theater, except ?? ''],
  );
  return rows.map((row) => ({ key: row.key, record: row.record }));
}

export async function countAirfieldsOf(tx: Db, theater: string): Promise<number> {
  const { rows } = await tx.query<{ n: number }>(
    `select count(*)::int as n from sot_airfields.airfields where record->>'theater' = $1`,
    [theater],
  );
  return rows[0]?.n ?? 0;
}
