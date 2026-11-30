// The airspace conflict rule (DES-SSOT-P04 §5.1, the plan's Global Constraints): another booking of the same
// { theater, airspaceId } whose time overlaps and whose altitude is less than 999 ft away. Only a booking that has
// not ended (endUtc > now) counts, for book and move alike. It runs in the change transaction, under the topic's
// row lock, so two sends cannot both pass it.

import type { Db } from '../../db/db.ts';
import type { AirspaceRef } from './validate.ts';

export const SEPARATION_FT = 999;

// The conflicting booking's id and altitude, the earliest by start, or null when there is none. excludeId is the
// booking being moved (null for a new one).
export async function findConflict(
  tx: Db,
  ref: AirspaceRef,
  start: string,
  end: string,
  altitudeFt: number,
  excludeId: number | null,
  now: Date,
): Promise<{ id: number; altitudeFt: number } | null> {
  const { rows } = await tx.query<{ id: unknown; altitude_ft: unknown }>(
    'select id, altitude_ft from sot_bookings.airspace ' +
      'where theater = $1 and airspace_id = $2 and ($3::bigint is null or id <> $3::bigint) ' +
      'and start_utc < $5::timestamptz and $4::timestamptz < end_utc and end_utc > $7::timestamptz ' +
      'and abs(altitude_ft - $6::int) < $8::int ' +
      'order by start_utc, id limit 1',
    [ref.theater, ref.airspaceId, excludeId, start, end, altitudeFt, now.toISOString(), SEPARATION_FT],
  );
  const row = rows[0];
  return row === undefined ? null : { id: Number(row.id), altitudeFt: Number(row.altitude_ft) };
}
