// What the airspace imports share when they send records (import-airspaces.ts from the Board, import-outlines.ts from
// the built FIR outlines): the stored rows, the order the SOT takes, and whether a stored record is a file's.

import { isDeepStrictEqual } from 'node:util';

import { airspaceKey, type Airspace } from '../../src/domains/airspaces/validate.ts';
import { readItem, type Connection } from '../sot-http.ts';

export type Obj = Record<string, unknown>;
export type Row = { key: string; record: Obj };

export const keyOf = (record: Airspace): string => airspaceKey(record.theater, record.airspaceId);

export async function readRows(conn: Connection, domain: string, item = 'all'): Promise<Row[]> {
  const answer = await readItem(conn, domain, item);
  if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
    throw new Error(`GET ${domain}/${item} did not answer OK with a list`);
  }
  return answer['value'] as Row[];
}

/**
 * The records in an order the SOT takes: an area after the ones it excludes that are among them (one already stored, in
 * `stored` keys, counts as placed). The keys that wait on each other, or on an area nowhere, when there is no order.
 */
export function inOrder(
  records: readonly Airspace[],
  stored: ReadonlySet<string> = new Set(),
): { ok: true; records: Airspace[] } | { ok: false; stuck: string[] } {
  const placed = new Set(stored);
  const ordered: Airspace[] = [];
  let waiting = [...records];
  while (waiting.length > 0) {
    const ready = waiting.filter(
      (r) => r.kind !== 'JURISDICTION' || r.excludes.every((code) => placed.has(airspaceKey(r.theater, code))),
    );
    if (ready.length === 0) return { ok: false, stuck: waiting.map(keyOf) };
    for (const record of ready) placed.add(keyOf(record));
    ordered.push(...ready);
    waiting = waiting.filter((r) => !ready.includes(r));
  }
  return { ok: true, records: ordered };
}

/** A stored record is the file's when they are equal but for the SOT's own `origin` and `handSet`. */
export function isSameRecord(stored: Obj, record: Airspace): boolean {
  const { origin, handSet } = stored;
  return isDeepStrictEqual(stored, { ...record, origin, handSet });
}
