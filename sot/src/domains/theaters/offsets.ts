// The UTC offset of each theater (local = Z + offset), for the sim clock: read from the theaters domain's table,
// and read again after every theaters.all change the in-process hub publishes. There is no file and no default: a
// theater with no record has no offset, and the clock answers NONE for it.

import type { Db } from '../../db/db.ts';
import { describeError } from '../../error-log.ts';
import type { Hub } from '../../stream/hub.ts';
import { topicOf } from '../registry.ts';
import { ALL_ITEM, THEATERS_DOMAIN } from './domain.ts';
import { theatersTable } from './table.ts';
import type { Theater } from './validate.ts';

export async function readUtcOffsets(db: Db): Promise<ReadonlyMap<string, number>> {
  const rows = await theatersTable.all(db);
  return new Map(rows.map((row) => [row.key, (row.record as Theater).utcOffsetHours]));
}

export type UtcOffsets = {
  /** The last map read; empty before the first load. */
  current(): ReadonlyMap<string, number>;
  /** Reads the map. A failure propagates (at start-up it is a start-up error). */
  load(): Promise<void>;
  /** Stops following the changes. */
  stop(): void;
};

export function followUtcOffsets({ db, hub }: { db: Db; hub: Pick<Hub, 'subscribe'> }): UtcOffsets {
  let offsets: ReadonlyMap<string, number> = new Map();
  // Only the newest read is kept, so a slow older read never overwrites a newer one.
  let started = 0;

  async function load(): Promise<void> {
    started += 1;
    const mine = started;
    const read = await readUtcOffsets(db);
    if (mine === started) offsets = read;
  }

  const stop = hub.subscribe([topicOf(THEATERS_DOMAIN, ALL_ITEM)], () => {
    // A failed reload keeps the last map; the next change reads again.
    load().catch((error: unknown) => {
      console.error(`theaters: reloading the UTC offsets failed: ${describeError(error)}`);
    });
  });

  return { current: () => offsets, load, stop };
}
