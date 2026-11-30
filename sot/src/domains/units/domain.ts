// The units domain (DES-SSOT-P05 §5.1): item all, one record per unit type, keyed by <kind>/<name> (SAM/SA-5), so
// each kind has its own key space. Only app admin sends it (record-ops.ts). A SAM's priority is unique among SAM
// records. The rule takes no row lock: every change to units.all already holds the topic's row lock (changes.ts),
// and the unique index in the migration backs it.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import { createRecordItem, createRecordTable, type RecordOp } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { type Unit, validateUnit } from './validate.ts';

export const UNITS_DOMAIN = 'units';
export const ALL_ITEM = 'all';

async function unitRules(tx: Db, op: RecordOp<Unit>): Promise<void> {
  if (op.op === 'delete') return; // every unit is a SAM so far; a second kind adds its kind test here
  const { priority } = op.record;
  const { rows } = await tx.query<{ key: string }>(
    `select key from sot_units.units where record->>'kind' = 'SAM' and record->'priority' = $1::jsonb and key <> $2
     order by key collate "C" limit 1`,
    [JSON.stringify(priority), op.key],
  );
  const holder = rows[0];
  if (holder !== undefined) throw new DomainRefusal(409, `Priority ${String(priority)} is already ${holder.key}`);
}

export function createUnitsDomain(): Domain {
  const all = createRecordItem({
    table: createRecordTable('sot_units', 'units'),
    notFound: 'Unit not found',
    validateRecord: validateUnit,
    rules: unitRules,
  });
  return { name: UNITS_DOMAIN, items: { [ALL_ITEM]: all } };
}
