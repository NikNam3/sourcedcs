// sot_bookings.airspace: one row per booking, past ones included. The row's id is the booking's id and is added to the
// record on read, so the record never holds a second copy of it. The columns beside the record are what it is selected
// by, and a change updates both.

import type { Db } from '../../db/db.ts';
import type { AirspaceRef, NewBooking } from './validate.ts';

export type BookingRecord = NewBooking & { createdAt: string };
export type Booking = BookingRecord & { id: number };

type Row = { id: unknown; record: BookingRecord };

function bookingOf({ id, record }: Row): Booking {
  return { ...record, id: Number(id) };
}

export async function insertBooking(tx: Db, record: BookingRecord): Promise<number> {
  const { airspaceRef: ref, startUtc, endUtc } = record;
  const { rows } = await tx.query<{ id: unknown }>(
    'insert into sot_bookings.airspace (theater, airspace_id, start_utc, end_utc, record) ' +
      'values ($1, $2, $3, $4, $5::jsonb) returning id',
    [ref.theater, ref.airspaceId, startUtc, endUtc, JSON.stringify(record)],
  );
  const row = rows[0];
  if (row === undefined) throw new Error('booking insert returned no id');
  return Number(row.id);
}

export async function updateBooking(tx: Db, { id, ...record }: Booking): Promise<void> {
  await tx.query('update sot_bookings.airspace set start_utc = $2, end_utc = $3, record = $4::jsonb where id = $1', [
    id,
    record.startUtc,
    record.endUtc,
    JSON.stringify(record),
  ]);
}

// The booking, its row locked for the rest of the transaction; null when there is none.
export async function findBooking(tx: Db, id: number): Promise<Booking | null> {
  const { rows } = await tx.query<Row>('select id, record from sot_bookings.airspace where id = $1 for update', [id]);
  return rows[0] === undefined ? null : bookingOf(rows[0]);
}

export async function deleteBooking(tx: Db, id: number): Promise<void> {
  await tx.query('delete from sot_bookings.airspace where id = $1', [id]);
}

// The area's bookings that are not over, running or still to come, by start.
export async function openBookingsOf(tx: Db, ref: AirspaceRef, now: Date): Promise<Booking[]> {
  const { rows } = await tx.query<Row>(
    'select id, record from sot_bookings.airspace ' +
      'where theater = $1 and airspace_id = $2 and end_utc > $3::timestamptz order by start_utc, id',
    [ref.theater, ref.airspaceId, now.toISOString()],
  );
  return rows.map(bookingOf);
}

export async function listBookings(db: Db): Promise<Booking[]> {
  const { rows } = await db.query<Row>('select id, record from sot_bookings.airspace order by start_utc, id');
  return rows.map(bookingOf);
}
