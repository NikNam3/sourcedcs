// What a booking fixes of its area (DES-SSOT-P05-AIRSPACE §5.1, rules 5 and 6). While one runs the area is hot, so its
// type, limits and outline stay and it cannot be deleted: crc-sync never needs an older copy of a hot area. While one
// is still to come, its block must still fit and the area must still take bookings. Each refusal names the booking.

import { isDeepStrictEqual } from 'node:util';

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import { fits } from '../bookings/area.ts';
import { conflictOf } from '../bookings/conflict.ts';
import { openBookingsOf, type Booking } from '../bookings/store.ts';
import { isBookable, type Airspace, type StoredAirspace } from './validate.ts';

/** What a running booking fixes. Compared by value: the database gives a record's fields back in another order. */
function shapeOf(airspace: Airspace): unknown[] {
  if (airspace.kind !== 'AREA') return [];
  return [airspace.type, airspace.floor, airspace.ceiling, airspace.geometry];
}

/** `after` is null for a delete. The caller has locked the area's row, so no booking of it is being written. */
export async function bookedAreaRule(tx: Db, before: StoredAirspace, after: Airspace | null, now: Date): Promise<void> {
  const bookings = await openBookingsOf(tx, before, now);
  const isRunning = (booking: Booking) => Date.parse(booking.startUtc) <= now.getTime();
  const running = bookings.find(isRunning);
  if (running !== undefined && (after === null || !isDeepStrictEqual(shapeOf(before), shapeOf(after)))) {
    throw new DomainRefusal(409, 'A booking is running', conflictOf(running));
  }
  const broken = bookings.find((booking) => after === null || !isBookable(after) || !fits(booking, after));
  if (broken !== undefined) throw new DomainRefusal(409, 'Booked', conflictOf(broken));
}
