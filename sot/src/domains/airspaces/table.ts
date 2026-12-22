// The airspaces domain's table, in its own file so the bookings and the theaters can read it without importing the
// domain.

import type { Db } from '../../db/db.ts';
import { createRecordTable } from '../record-ops.ts';
import type { StoredAirspace } from './validate.ts';

export type AirspaceRow = { key: string; record: StoredAirspace };

export const airspacesTable = createRecordTable('sot_airspaces', 'airspaces', { versioned: true });

// The airspace, its row locked for the rest of the change transaction; null when there is none. A booking takes it for
// key share and a change of the airspace for update, so an area cannot shrink while a booking of it is being written
// (DES-SSOT-P05-AIRSPACE §5.4).
export async function lockAirspace(tx: Db, key: string, mode: 'key share' | 'update'): Promise<StoredAirspace | null> {
  const { rows } = await tx.query<{ record: StoredAirspace }>(
    `select record from sot_airspaces.airspaces where key = $1 for ${mode}`,
    [key],
  );
  return rows[0]?.record ?? null;
}

export async function airspacesOf(db: Db, theater: string): Promise<AirspaceRow[]> {
  const { rows } = await db.query<AirspaceRow>(
    `select key, record from sot_airspaces.airspaces where record->>'theater' = $1 order by key collate "C"`,
    [theater],
  );
  return rows;
}
