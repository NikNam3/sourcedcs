// The airspaces' cross-record rules (DES-SSOT-P05-AIRSPACE §5.1), in the change transaction before the write; each
// refuses with a 409. The theater's row is locked as an airfield put locks it, then the airspace's own.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import type { RecordOp } from '../record-ops.ts';
import { lockTheater } from '../theaters/table.ts';
import { bookedAreaRule } from './booked-area.ts';
import { findSharedVolume } from './shared-volume.ts';
import { airspacesOf, lockAirspace, type AirspaceRow } from './table.ts';
import type { Airspace, Jurisdiction, StoredAirspace } from './validate.ts';

function refuse(error: string): never {
  throw new DomainRefusal(409, error);
}

function controlAreas(airspaces: readonly Airspace[]): Jurisdiction[] {
  return airspaces.filter((airspace) => airspace.kind === 'JURISDICTION');
}

function nameRule(airspace: Airspace, others: readonly AirspaceRow[]): void {
  const name = airspace.name.toLowerCase();
  const holder = others.find((other) => other.record.name.toLowerCase() === name);
  if (holder !== undefined) refuse(`Name ${airspace.name} is already airspace ${holder.record.airspaceId}`);
}

function controlAreaRules(area: Jurisdiction, others: readonly AirspaceRow[]): void {
  const areas = controlAreas(others.map((other) => other.record));
  const missing = area.excludes.find((id) => !areas.some((other) => other.airspaceId === id));
  if (missing !== undefined) refuse(`excludes: ${missing} is not a JURISDICTION area`);
  const shared = findSharedVolume([...areas, area], area.airspaceId);
  if (shared !== null) refuse(`${shared.join(' and ')} share airspace`);
}

async function putRules(tx: Db, key: string, after: Airspace, now: Date): Promise<void> {
  if (!(await lockTheater(tx, after.theater, 'key share'))) refuse(`Theater ${after.theater} not found`);
  const before = await lockAirspace(tx, key, 'update');
  if (before !== null && before.kind !== after.kind) {
    const was = `${before.airspaceId} is ${before.kind === 'AREA' ? 'an' : 'a'} ${before.kind}`;
    refuse(`${was}: delete it and make a new airspace to change its kind`);
  }
  if (before !== null) await bookedAreaRule(tx, before, after, now);
  const others = (await airspacesOf(tx, after.theater)).filter((other) => other.key !== key);
  nameRule(after, others);
  if (after.kind === 'JURISDICTION') controlAreaRules(after, others);
}

async function deleteRules(tx: Db, before: StoredAirspace, now: Date): Promise<void> {
  await bookedAreaRule(tx, before, null, now);
  const areas = controlAreas((await airspacesOf(tx, before.theater)).map((row) => row.record));
  const holder = areas.find((area) => area.excludes.includes(before.airspaceId));
  if (holder !== undefined) refuse(`${holder.airspaceId} excludes ${before.airspaceId}`);
}

export async function airspaceRules(tx: Db, op: RecordOp<Airspace>, now: Date): Promise<void> {
  if (op.op === 'put') return putRules(tx, op.key, op.record, now);
  // A key that is not there is the 404 of record-ops.ts.
  const before = await lockAirspace(tx, op.key, 'update');
  if (before !== null) await deleteRules(tx, before, now);
}
