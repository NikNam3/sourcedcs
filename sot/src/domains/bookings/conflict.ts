// Two bookings of one area clash when both their times and their blocks overlap (DES-SSOT-P05-AIRSPACE §5.2). A shared
// altitude is an overlap, because two flights would hold it; a shared time is not, because one ends as the other starts.

import type { Conflict } from '../../domain-refusal.ts';
import type { Band } from '../limits.ts';
import { resolveBlock } from './area.ts';
import type { Booking } from './store.ts';
import type { Slot } from './validate.ts';

function overlap(a: Slot, b: Slot, area: Band): boolean {
  const [blockA, blockB] = [resolveBlock(a, area), resolveBlock(b, area)];
  return (
    Date.parse(a.startUtc) < Date.parse(b.endUtc) &&
    Date.parse(b.startUtc) < Date.parse(a.endUtc) &&
    blockA.floorFt <= blockB.ceilingFt &&
    blockB.floorFt <= blockA.ceilingFt
  );
}

/** The first of the area's open bookings in the way of this one. */
export function findConflict(slot: Slot, others: readonly Booking[], area: Band): Booking | undefined {
  return others.find((other) => overlap(slot, other, area));
}

/** What a refusal says about the booking in the way: no name, no account. */
export function conflictOf({ id, startUtc, endUtc, floor, ceiling, callsigns }: Booking): Conflict {
  return { id, startUtc, endUtc, floor, ceiling, callsigns };
}
