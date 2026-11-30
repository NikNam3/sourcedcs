// A unit type record's checks (DES-SSOT-P05 §5.1). Every record names its kind, and the kinds table (kinds.ts) gives
// each kind its own check and, optionally, its own cross-record rules. This file holds the shared shapes and helpers
// and the dispatch on kind. A kind is added by one entry in kinds.ts and its own file.

import type { Db } from '../../db/db.ts';

export type Unit = { kind: string };

export type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

export type KindEntry<R extends Unit = Unit> = {
  /** Checks the whole record, its key included, and rebuilds it from the checked fields. */
  check(key: string, record: Record<string, unknown>): Checked<R>;
  /** Cross-record rules for a put of this kind, in the change transaction; they refuse with DomainRefusal(409, …). */
  rules?(tx: Db, key: string, record: R): Promise<void>;
};

export type KindTable = Readonly<Record<string, KindEntry>>;

export function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

export function isInteger(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

export function fail(detail: string): { ok: false; detail: string } {
  return { ok: false, detail };
}

export function unknownKey(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  const extra = Object.keys(record).find((name) => !keys.includes(name));
  return extra === undefined ? undefined : `record has an unknown key ${extra}`;
}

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
