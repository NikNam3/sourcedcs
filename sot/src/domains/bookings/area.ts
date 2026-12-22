// The booked area: locked, so that it keeps its limits until the booking is written, and the block inside it. A null
// limit of a block is the area's own.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import { lockAirspace } from '../airspaces/table.ts';
import { airspaceKey, isBookable, type Area } from '../airspaces/validate.ts';
import { ceilingFt, floorFt, type Band } from '../limits.ts';
import type { AirspaceRef } from './validate.ts';

export async function lockBookedArea(tx: Db, ref: AirspaceRef): Promise<Area> {
  const airspace = await lockAirspace(tx, airspaceKey(ref.theater, ref.airspaceId), 'key share');
  if (airspace === null) throw new DomainRefusal(404, 'Airspace not found');
  if (!isBookable(airspace)) throw new DomainRefusal(409, 'This airspace takes no bookings');
  return airspace;
}

export function resolveBlock(block: Band, area: Band): { floorFt: number; ceilingFt: number } {
  return { floorFt: floorFt(block.floor ?? area.floor), ceilingFt: ceilingFt(block.ceiling ?? area.ceiling) };
}

/** Is the block a real band, inside the area? */
export function fits(block: Band, area: Band): boolean {
  const { floorFt: floor, ceilingFt: ceiling } = resolveBlock(block, area);
  return floor < ceiling && floor >= floorFt(area.floor) && ceiling <= ceilingFt(area.ceiling);
}
