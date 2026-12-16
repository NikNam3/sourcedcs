// A theater that still has airspaces cannot be deleted. The airfields' rule has locked the theater's row before, and an
// airspace put locks it too, so the two cannot both pass at once.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import { lockTheater } from '../theaters/table.ts';
import { airspacesOf } from './table.ts';

export async function theaterAirspacesRule(tx: Db, theater: string): Promise<void> {
  if (!(await lockTheater(tx, theater, 'update'))) return;
  const { length } = await airspacesOf(tx, theater);
  if (length > 0) {
    throw new DomainRefusal(
      409,
      `Theater ${theater} still has ${String(length)} ${length === 1 ? 'airspace' : 'airspaces'}`,
    );
  }
}
