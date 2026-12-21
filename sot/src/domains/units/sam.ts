// The SAM unit kind (DES-SSOT-P05 §5.1). The check is refdata/schema/sam-systems.schema.json's system entry plus kind
// and priority (the old file order: the first system with a detect match wins). The key is SAM/<shortName> of the
// record. No other keys. The rule: a priority is unique among SAM records. It takes no row lock: every change to
// units.all already holds the topic's row lock (changes.ts), and the unique index in the migration backs it.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import { type Checked, fail, isInteger, isText, unknownKey } from '../checks.ts';
import type { KindEntry } from './validate.ts';

export type Sam = {
  kind: 'SAM';
  shortName: string;
  name: string;
  detect: string[];
  launchers: string[];
  radars: string[];
  rangeNm: number;
  maxAltFt: number;
  priority: number;
};

const SAM_KEYS = ['kind', 'shortName', 'name', 'detect', 'launchers', 'radars', 'rangeNm', 'maxAltFt', 'priority'];

// DCS unit type names: a non-empty array of distinct non-empty strings.
function checkTypes(field: string, value: unknown): Checked<string[]> {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isText) || new Set(value).size !== value.length) {
    return fail(`${field} must be a non-empty array of distinct non-empty strings`);
  }
  return { ok: true, value: [...value] };
}

export function validateSam(key: string, record: Record<string, unknown>): Checked<Sam> {
  const extra = unknownKey(record, SAM_KEYS);
  if (extra !== undefined) return fail(extra);
  const { shortName, name, rangeNm, maxAltFt, priority } = record;
  if (!isText(shortName)) return fail('shortName must be a non-empty string');
  if (!isText(name)) return fail('name must be a non-empty string');
  const detect = checkTypes('detect', record.detect);
  if (!detect.ok) return detect;
  const launchers = checkTypes('launchers', record.launchers);
  if (!launchers.ok) return launchers;
  const radars = checkTypes('radars', record.radars);
  if (!radars.ok) return radars;
  if (typeof rangeNm !== 'number' || !Number.isFinite(rangeNm) || rangeNm <= 0) {
    return fail('rangeNm must be a number above 0');
  }
  if (!isInteger(maxAltFt, 1)) return fail('maxAltFt must be an integer of at least 1');
  if (!isInteger(priority, 0)) return fail('priority must be an integer of at least 0');
  const expected = `SAM/${shortName}`;
  if (key !== expected) return fail(`key must be <kind>/<shortName> of the record, ${expected}`);
  const value: Sam = {
    kind: 'SAM',
    shortName,
    name,
    detect: detect.value,
    launchers: launchers.value,
    radars: radars.value,
    rangeNm,
    maxAltFt,
    priority,
  };
  return { ok: true, value };
}

export async function samPriorityRule(tx: Db, key: string, record: Sam): Promise<void> {
  const { rows } = await tx.query<{ key: string }>(
    `select key from sot_units.units where record->>'kind' = 'SAM' and record->'priority' = $1::jsonb and key <> $2
     order by key collate "C" limit 1`,
    [JSON.stringify(record.priority), key],
  );
  const holder = rows[0];
  if (holder !== undefined)
    throw new DomainRefusal(409, `Priority ${String(record.priority)} is already ${holder.key}`);
}

export const SAM_KIND: KindEntry<Sam> = { check: validateSam, rules: samPriorityRule };
