// sot_bookings.airspace: one row per booking, past ones included. The row's id is the booking's id and is added to
// the record on read, so the record never holds a second copy of it. The columns beside the record copy the fields
// the conflict rule reads, and a move updates both.

import type { Db } from '../../db/db.ts';
import type { NewBooking, Slot } from './validate.ts';

export type BookingRecord = NewBooking & { createdAt: string };
export type StoredBooking = BookingRecord & { id: number };

export async function insertBooking(tx: Db, record: BookingRecord): Promise<number> {
  const { rows } = await tx.query<{ id: unknown }>(
    'insert into sot_bookings.airspace (theater, airspace_id, altitude_ft, start_utc, end_utc, record) ' +
      'values ($1, $2, $3, $4, $5, $6::jsonb) returning id',
    [
      record.airspaceRef.theater,
      record.airspaceRef.airspaceId,
      record.altitudeFt,
      record.startUtc,
      record.endUtc,
      JSON.stringify(record),
    ],
  );
  const row = rows[0];
  if (row === undefined) throw new Error('booking insert returned no id');
  return Number(row.id);
}

// The booking's record with its id, or null when there is none. The row is locked for the rest of the transaction.
export async function findBooking(tx: Db, id: number): Promise<StoredBooking | null> {
  const { rows } = await tx.query<{ record: BookingRecord }>(
    'select record from sot_bookings.airspace where id = $1 for update',
    [id],
  );
  const row = rows[0];
  return row === undefined ? null : { ...row.record, id };
}

export async function moveBooking(tx: Db, id: number, slot: Slot): Promise<void> {
  await tx.query(
    'update sot_bookings.airspace set start_utc = $2, end_utc = $3, altitude_ft = $4, record = record || $5::jsonb ' +
      'where id = $1',
    [id, slot.startUtc, slot.endUtc, slot.altitudeFt, JSON.stringify(slot)],
  );
}

// Answers whether the booking was there.
export async function deleteBooking(tx: Db, id: number): Promise<boolean> {
  const { rows } = await tx.query<{ id: unknown }>('delete from sot_bookings.airspace where id = $1 returning id', [
    id,
  ]);
  return rows.length > 0;
}

// Every booking with its id, ordered by start (then id).
export async function listBookings(db: Db): Promise<StoredBooking[]> {
  const { rows } = await db.query<{ id: unknown; record: BookingRecord }>(
    'select id, record from sot_bookings.airspace order by start_utc, id',
  );
  return rows.map((row) => ({ ...row.record, id: Number(row.id) }));
}
