// The bookings domain (DES-SSOT-P05-AIRSPACE §5.2, ADR 0182): item airspace, every booked block of an area, past ones
// included. A running booking is what makes its area hot; there is no other field for it. The website and crc-sync book,
// change and cancel; who may do it is theirs to check. The event carries { op, id }, never the record.

import { ok } from '../../answer.ts';
import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import type { Domain, ItemDef } from '../registry.ts';
import { fits, lockBookedArea } from './area.ts';
import { conflictOf, findConflict } from './conflict.ts';
import { deleteBooking, findBooking, insertBooking, listBookings, openBookingsOf, updateBooking } from './store.ts';
import type { Booking } from './store.ts';
import { validateBookingChange, type BookingChange, type NewBooking } from './validate.ts';

export const BOOKINGS_DOMAIN = 'bookings';
export const AIRSPACE_ITEM = 'airspace';

const SENDERS: ReadonlySet<string> = new Set(['sourcedcs-web', 'crc-sync']);
const IS_OVER = 'Booking is over';

function isOver({ endUtc }: { endUtc: string }, now: Date): boolean {
  return Date.parse(endUtc) <= now.getTime();
}

// The whole booking as it would be after the change; `id` is the one being changed, null for a new one.
async function refuseWrong(tx: Db, booking: NewBooking, id: number | null, now: Date): Promise<void> {
  const area = await lockBookedArea(tx, booking.airspaceRef);
  if (Date.parse(booking.endUtc) <= Date.parse(booking.startUtc)) {
    throw new DomainRefusal(400, 'The end must be after the start');
  }
  if (!fits(booking, area)) throw new DomainRefusal(400, 'The block is outside the airspace limits');
  const others = (await openBookingsOf(tx, booking.airspaceRef, now)).filter((other) => other.id !== id);
  const conflict = findConflict(booking, others, area);
  if (conflict !== undefined) throw new DomainRefusal(409, 'Already booked', conflictOf(conflict));
}

// A booking that is over is history: it neither changes nor goes.
async function openBooking(tx: Db, id: number, now: Date): Promise<Booking> {
  const booking = await findBooking(tx, id);
  if (booking === null) throw new DomainRefusal(404, 'Booking not found');
  if (isOver(booking, now)) throw new DomainRefusal(409, IS_OVER);
  return booking;
}

export function createBookingsDomain({ now }: { now: () => Date }): Domain {
  const airspace: ItemDef = {
    senders: SENDERS,
    validate: validateBookingChange,
    async apply(tx, value) {
      const change = value as BookingChange;
      const at = now();
      if (change.op === 'book') {
        const { booking } = change;
        await refuseWrong(tx, booking, null, at);
        if (isOver(booking, at)) throw new DomainRefusal(409, IS_OVER);
        const id = await insertBooking(tx, { ...booking, createdAt: at.toISOString() });
        return { payload: { op: 'book', id }, result: { id } };
      }
      const booking = await openBooking(tx, change.id, at);
      if (change.op === 'cancel') {
        await deleteBooking(tx, change.id);
      } else {
        const after = { ...booking, ...change.fields };
        await refuseWrong(tx, after, change.id, at);
        // Only its end may go into the past (cold now); a booking moved there whole could not be corrected any more.
        if (isOver(after, at) && after.startUtc !== booking.startUtc) throw new DomainRefusal(409, IS_OVER);
        await updateBooking(tx, after);
      }
      return { payload: { op: change.op, id: change.id } };
    },
    async read(db) {
      return ok(await listBookings(db), now());
    },
  };
  return { name: BOOKINGS_DOMAIN, items: { [AIRSPACE_ITEM]: airspace } };
}
