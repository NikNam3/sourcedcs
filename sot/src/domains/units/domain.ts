// The units domain (DES-SSOT-P05 §5.1): item all, one record per unit type, keyed by <kind>/<name> (SAM/SA-5), so
// each kind has its own key space. Only app admin sends it (record-ops.ts). The record's check and a put's rules are
// the record's kind's (kinds.ts); this file only dispatches. A delete has no rule beyond the 404.

import type { Db } from '../../db/db.ts';
import { createRecordItem, createRecordTable, type RecordOp } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { UNIT_KINDS } from './kinds.ts';
import { kindEntry, type KindTable, type Unit, validateUnit } from './validate.ts';

export const UNITS_DOMAIN = 'units';
export const ALL_ITEM = 'all';

// kinds is the kinds table; a test may pass its own.
export function createUnitsDomain(kinds: KindTable = UNIT_KINDS): Domain {
  const all = createRecordItem({
    table: createRecordTable('sot_units', 'units'),
    notFound: 'Unit not found',
    exists: 'Unit already exists',
    validateRecord: (key, record) => validateUnit(kinds, key, record),
    async rules(tx: Db, op: RecordOp<Unit>) {
      if (op.op === 'put') await kindEntry(kinds, op.record.kind)?.rules?.(tx, op.key, op.record);
    },
  });
  return { name: UNITS_DOMAIN, items: { [ALL_ITEM]: all } };
}
