// The weapons domain (DES-SSOT-P05 §5.1): three items, each a record item (record-ops.ts) that only app admin sends.
// all: a DCS CLSID to its display name. codes: the squadron's loadout code to {name, full, cat}. dcs-names: a DCS
// weapon name to {cat, code}. A dcs-names code that is not null names a codes row, so that row cannot be deleted
// while it is named. Both rules lock the codes row (a dcs-names put for key share, a codes delete for update), so a
// put and a delete running at the same time cannot both pass, while a codes put does not wait for a dcs-names put.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import { createRecordItem, createRecordTable, type RecordOp } from '../record-ops.ts';
import type { Domain } from '../registry.ts';
import { type Code, type DcsName, validateCode, validateDcsName, validateName } from './validate.ts';

export const WEAPONS_DOMAIN = 'weapons';

async function lockCode(tx: Db, code: string, mode: 'key share' | 'update'): Promise<boolean> {
  const { rows } = await tx.query(`select 1 from sot_weapons.codes where key = $1 for ${mode}`, [code]);
  return rows.length > 0;
}

async function dcsNameRules(tx: Db, op: RecordOp<DcsName>): Promise<void> {
  if (op.op === 'delete' || op.record.code === null) return;
  if (!(await lockCode(tx, op.record.code, 'key share'))) {
    throw new DomainRefusal(409, `Code ${op.record.code} not found`);
  }
}

async function codeRules(tx: Db, op: RecordOp<Code>): Promise<void> {
  if (op.op === 'put' || !(await lockCode(tx, op.key, 'update'))) return;
  const { rows } = await tx.query<{ key: string }>(
    `select key from sot_weapons.dcs_names where record->>'code' = $1 order by key collate "C" limit 1`,
    [op.key],
  );
  const user = rows[0];
  if (user !== undefined) throw new DomainRefusal(409, `Code ${op.key} is used by ${user.key}`);
}

export function createWeaponsDomain(): Domain {
  const all = createRecordItem({
    table: createRecordTable('sot_weapons', 'names'),
    notFound: 'Weapon not found',
    exists: 'Weapon already exists',
    validateRecord: validateName,
  });
  const codes = createRecordItem({
    table: createRecordTable('sot_weapons', 'codes'),
    notFound: 'Code not found',
    exists: 'Code already exists',
    validateRecord: validateCode,
    rules: codeRules,
  });
  const dcsNames = createRecordItem({
    table: createRecordTable('sot_weapons', 'dcs_names'),
    notFound: 'DCS weapon name not found',
    exists: 'DCS weapon name already exists',
    validateRecord: validateDcsName,
    rules: dcsNameRules,
  });
  return { name: WEAPONS_DOMAIN, items: { all, codes, 'dcs-names': dcsNames } };
}
