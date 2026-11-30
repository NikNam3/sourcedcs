// The bookings domain (DES-SSOT-P04 §5.1): item airspace, every airspace booking, past ones included. Only
// sourcedcs-web sends it. A send books, moves or cancels one booking; the event carries { op, id }, never the record.
// The conflict check runs inside the change transaction (conflict.ts).

import { ok } from '../../answer.ts';
import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import type { Domain, ItemDef } from '../registry.ts';
import { findConflict, SEPARATION_FT } from './conflict.ts';
import { deleteBooking, findBooking, insertBooking, listBookings, moveBooking } from './store.ts';
import { validateBookingChange, type AirspaceRef, type BookingChange, type Slot } from './validate.ts';

export const BOOKINGS_DOMAIN = 'bookings';
export const AIRSPACE_ITEM = 'airspace';

const NOT_FOUND = 'Booking not found';

async function refuseConflict(tx: Db, ref: AirspaceRef, slot: Slot, excludeId: number | null, now: Date) {
  const conflict = await findConflict(tx, ref, slot.startUtc, slot.endUtc, slot.altitudeFt, excludeId, now);
  if (conflict !== null) {
    throw new DomainRefusal(
      409,
      `Airspace already booked at ${String(conflict.altitudeFt)}ft in an overlapping time window — ` +
        `choose an altitude at least ${String(SEPARATION_FT)}ft away`,
    );
  }
}

export function createBookingsDomain({ now }: { now: () => Date }): Domain {
  const airspace: ItemDef = {
    senders: new Set(['sourcedcs-web']),
    validate: validateBookingChange,
    async apply(tx, value) {
      const change = value as BookingChange;
      if (change.op === 'cancel') {
        if (!(await deleteBooking(tx, change.id))) throw new DomainRefusal(404, NOT_FOUND);
        return { payload: { op: 'cancel', id: change.id } };
      }
      if (change.op === 'move') {
        const booking = await findBooking(tx, change.id);
        if (booking === null) throw new DomainRefusal(404, NOT_FOUND);
        const slot = { startUtc: change.startUtc, endUtc: change.endUtc, altitudeFt: change.altitudeFt };
        await refuseConflict(tx, booking.airspaceRef, slot, change.id, now());
        await moveBooking(tx, change.id, slot);
        return { payload: { op: 'move', id: change.id } };
      }
      const at = now();
      await refuseConflict(tx, change.booking.airspaceRef, change.booking, null, at);
      const id = await insertBooking(tx, { ...change.booking, createdAt: at.toISOString() });
      return { payload: { op: 'book', id }, result: { id } };
    },
    async read(db) {
      return ok(await listBookings(db), now());
    },
  };
  return { name: BOOKINGS_DOMAIN, items: { [AIRSPACE_ITEM]: airspace } };
}
