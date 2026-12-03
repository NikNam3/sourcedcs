// sot_flight_plans.plans: one row per active plan. The row's id is the plan's id and is added to the record on
// read, so the record never holds a second copy of it.

import type { Db } from '../../db/db.ts';

export type PlanRecord = Record<string, unknown> & { aircraftId: string };
export type StoredPlan = PlanRecord & { id: number };

// Inserts the plan, or answers the id of the plan already filed for its callsign.
export async function insertPlan(
  tx: Db,
  record: PlanRecord,
): Promise<{ inserted: true; id: number } | { inserted: false; existingId: number }> {
  const { rows } = await tx.query<{ id: unknown }>(
    'insert into sot_flight_plans.plans (aircraft_id, record) values ($1, $2::jsonb) ' +
      'on conflict (aircraft_id) do nothing returning id',
    [record.aircraftId, JSON.stringify(record)],
  );
  const row = rows[0];
  if (row !== undefined) return { inserted: true, id: Number(row.id) };
  const existing = await tx.query<{ id: unknown }>('select id from sot_flight_plans.plans where aircraft_id = $1', [
    record.aircraftId,
  ]);
  const found = existing.rows[0];
  if (found === undefined) throw new Error(`plan for ${record.aircraftId} conflicted but has no row`);
  return { inserted: false, existingId: Number(found.id) };
}

// Replaces plan id's fields with the record's, keeping the stored submittedBy, submittedAt and status. When it
// does not, existingId is null for no such plan, else the id of the other plan that holds the record's callsign. A
// plan filed with that callsign between the check and the update fails on the unique index (the database error).
export async function updatePlan(
  tx: Db,
  id: number,
  record: PlanRecord,
): Promise<{ updated: true } | { updated: false; existingId: number | null }> {
  const found = await tx.query('select id from sot_flight_plans.plans where id = $1 for update', [id]);
  if (found.rows.length === 0) return { updated: false, existingId: null };
  const held = await tx.query<{ id: unknown }>(
    'select id from sot_flight_plans.plans where aircraft_id = $1 and id <> $2',
    [record.aircraftId, id],
  );
  const other = held.rows[0];
  if (other !== undefined) return { updated: false, existingId: Number(other.id) };
  await tx.query(
    'update sot_flight_plans.plans set aircraft_id = $2, record = $3::jsonb || jsonb_build_object(' +
      "'submittedBy', record->'submittedBy', 'submittedAt', record->'submittedAt', 'status', record->'status') " +
      'where id = $1',
    [id, record.aircraftId, JSON.stringify(record)],
  );
  return { updated: true };
}

// Deletes the given ids and answers the ones that were there, in id order.
export async function deletePlans(tx: Db, ids: readonly number[]): Promise<number[]> {
  const { rows } = await tx.query<{ id: unknown }>(
    'delete from sot_flight_plans.plans where id = any($1::bigint[]) returning id',
    [ids],
  );
  return rows.map((row) => Number(row.id)).sort((a, b) => a - b);
}

// Every plan with its id, ordered by id.
export async function listPlans(db: Db): Promise<StoredPlan[]> {
  const { rows } = await db.query<{ id: unknown; record: PlanRecord }>(
    'select id, record from sot_flight_plans.plans order by id',
  );
  return rows.map((row) => ({ ...row.record, id: Number(row.id) }));
}
