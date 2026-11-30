// The theaters domain's table, in its own file so the airfields rules can read it without importing the domain.

import type { Db } from '../../db/db.ts';
import { createRecordTable } from '../record-ops.ts';

export const theatersTable = createRecordTable('sot_theaters', 'theaters');

// Locks the theater's row for the rest of the change transaction and answers whether it is there. An airfield put
// takes it for key share and a theater delete takes it for update, so the two cannot both pass their rules at once;
// a theater put (an update of the record, never the key) does not wait for an airfield put.
export async function lockTheater(tx: Db, key: string, mode: 'key share' | 'update'): Promise<boolean> {
  const { rows } = await tx.query(`select 1 from sot_theaters.theaters where key = $1 for ${mode}`, [key]);
  return rows.length > 0;
}
