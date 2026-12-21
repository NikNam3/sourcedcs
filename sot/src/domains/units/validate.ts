// A unit type record's checks (DES-SSOT-P05 §5.1). Every record names its kind, and the kinds table (kinds.ts) gives
// each kind its own check and, optionally, its own cross-record rules. This file holds the kind entry's shape and the
// dispatch on kind; the generic checks are ../checks.ts. A kind is added by one entry in kinds.ts and its own file.

import type { Db } from '../../db/db.ts';
import { type Checked, fail, isText } from '../checks.ts';

export type Unit = { kind: string };

export type KindEntry<R extends Unit = Unit> = {
  /** Checks the whole record, its key included, and rebuilds it from the checked fields. */
  check(key: string, record: Record<string, unknown>): Checked<R>;
  /** Cross-record rules for a put of this kind, in the change transaction; they refuse with DomainRefusal(409, …). */
  rules?(tx: Db, key: string, record: R): Promise<void>;
};

export type KindTable = Readonly<Record<string, KindEntry>>;

export function kindEntry(kinds: KindTable, kind: string): KindEntry | undefined {
  return Object.hasOwn(kinds, kind) ? kinds[kind] : undefined;
}

export function validateUnit(kinds: KindTable, key: string, record: Record<string, unknown>): Checked<Unit> {
  const { kind } = record;
  if (!isText(kind)) return fail('kind must be a non-empty string');
  const entry = kindEntry(kinds, kind);
  if (entry === undefined) return fail(`unknown unit kind ${kind}`);
  return entry.check(key, record);
}
