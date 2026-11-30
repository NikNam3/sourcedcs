// The airfields' cross-record rules (DES-SSOT-P05 §5.1), ported from refdata/check/airfields.test.mjs. They run in
// the change transaction before the write and refuse with a 409. A put needs its theater to exist, and within that
// theater its icao (unless NONE) and each of its names (dcsName and aliases) must belong to no other airfield. A
// delete has no rule beyond the 404.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import type { RecordOp } from '../record-ops.ts';
import { lockTheater } from '../theaters/table.ts';
import { airfieldsOf, countAirfieldsOf } from './table.ts';
import type { Airfield } from './validate.ts';

function namesOf(airfield: Airfield): string[] {
  return [airfield.dcsName, ...airfield.aliases];
}

export async function airfieldRules(tx: Db, op: RecordOp<Airfield>): Promise<void> {
  if (op.op === 'delete') return;
  const airfield = op.record;
  if (!(await lockTheater(tx, airfield.theater, 'key share'))) {
    throw new DomainRefusal(409, `Theater ${airfield.theater} not found`);
  }
  const others = (await airfieldsOf(tx, airfield.theater, op.key)).map((row) => ({
    key: row.key,
    airfield: row.record as Airfield,
  }));
  if (airfield.icao !== null) {
    const holder = others.find((other) => other.airfield.icaoKind !== 'NONE' && other.airfield.icao === airfield.icao);
    if (holder !== undefined) throw new DomainRefusal(409, `ICAO ${airfield.icao} is already airfield ${holder.key}`);
  }
  for (const name of namesOf(airfield)) {
    const holder = others.find((other) => namesOf(other.airfield).includes(name));
    if (holder !== undefined) throw new DomainRefusal(409, `Name ${name} is already airfield ${holder.key}`);
  }
}

// The theaters delete rule: a theater that an airfield names cannot be deleted. It locks the theater row first, so
// an airfield put running at the same time either waits for the delete or is counted.
export async function theaterDeleteRule(tx: Db, theater: string): Promise<void> {
  if (!(await lockTheater(tx, theater, 'update'))) return;
  const count = await countAirfieldsOf(tx, theater);
  if (count > 0) {
    throw new DomainRefusal(
      409,
      `Theater ${theater} still has ${String(count)} ${count === 1 ? 'airfield' : 'airfields'}`,
    );
  }
}
