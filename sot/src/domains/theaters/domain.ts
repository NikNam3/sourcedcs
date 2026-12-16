// The theaters domain (DES-SSOT-P05 §5.1): item all, the fixed facts of each DCS theater, keyed by the name
// GetTheatre returns. Only app admin sends it (record-ops.ts). The SOT's own sim clock reads the UTC offsets from
// it (offsets.ts).

import { theaterDeleteRule } from '../airfields/rules.ts';
import { theaterAirspacesRule } from '../airspaces/theater-rule.ts';
import type { Db } from '../../db/db.ts';
import { createRecordItem, type RecordOp } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { theatersTable } from './table.ts';
import { type Theater, validateTheater } from './validate.ts';

export const THEATERS_DOMAIN = 'theaters';
export const ALL_ITEM = 'all';

// The cross-record rules, run in the change transaction: a theater that an airfield or an
// airspace names cannot be deleted.
async function theaterRules(tx: Db, op: RecordOp<Theater>): Promise<void> {
  if (op.op !== 'delete') return;
  await theaterDeleteRule(tx, op.key);
  await theaterAirspacesRule(tx, op.key);
}

export function createTheatersDomain(): Domain {
  const all = createRecordItem({
    table: theatersTable,
    notFound: 'Theater not found',
    exists: 'Theater already exists',
    validateRecord: validateTheater,
    rules: theaterRules,
  });
  return { name: THEATERS_DOMAIN, items: { [ALL_ITEM]: all } };
}
