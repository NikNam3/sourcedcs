// sot_flight_plans.plans: one row per plan. The row's id is the plan's id and is added to the record on read, so
// the record never holds a second copy of it. Only an open plan (submitted or active) holds its callsign: OPEN is
// the predicate of migration 0002's partial unique index, word for word, so ON CONFLICT infers that index.

import type { Db } from '../../db/db.ts';

export type PlanRecord = Record<string, unknown> & { aircraftId: string };
export type StoredPlan = PlanRecord & { id: number };
// The open plan that holds a callsign: its id and its status (submitted or active).
export type OpenPlan = { id: number; status: string };

const OPEN = "record->>'status' in ('submitted', 'active')";

// Inserts the plan, or answers the open plan already filed for its callsign.
export async function insertPlan(
  tx: Db,
  record: PlanRecord,
): Promise<{ inserted: true; id: number } | { inserted: false; existing: OpenPlan }> {
  const { rows } = await tx.query<{ id: unknown }>(
    'insert into sot_flight_plans.plans (aircraft_id, record) values ($1, $2::jsonb) ' +
      `on conflict (aircraft_id) where ${OPEN} do nothing returning id`,
    [record.aircraftId, JSON.stringify(record)],
  );
  const row = rows[0];
  if (row !== undefined) return { inserted: true, id: Number(row.id) };
  const existing = await tx.query<{ id: unknown; status: string }>(
    `select id, record->>'status' as status from sot_flight_plans.plans where aircraft_id = $1 and ${OPEN}`,
    [record.aircraftId],
  );
  const found = existing.rows[0];
  if (found === undefined) throw new Error(`plan for ${record.aircraftId} conflicted but has no row`);
  return { inserted: false, existing: { id: Number(found.id), status: found.status } };
}

// Replaces plan id's fields with the record's, keeping the stored submittedBy, submittedAt and status (the domain
// amends only a submitted plan, so there is no statusAt to keep). When it does not, existing is null for no such
// plan, else the other open plan that holds the record's callsign. No other change to the item runs between the check and the update: recordChange holds the
// topic row FOR UPDATE.
export async function updatePlan(
  tx: Db,
  id: number,
  record: PlanRecord,
): Promise<{ updated: true } | { updated: false; existing: OpenPlan | null }> {
  const found = await tx.query('select id from sot_flight_plans.plans where id = $1 for update', [id]);
  if (found.rows.length === 0) return { updated: false, existing: null };
  const held = await tx.query<{ id: unknown; status: string }>(
    `select id, record->>'status' as status from sot_flight_plans.plans where aircraft_id = $1 and id <> $2 and ${OPEN}`,
    [record.aircraftId, id],
  );
  const other = held.rows[0];
  if (other !== undefined) return { updated: false, existing: { id: Number(other.id), status: other.status } };
  await tx.query(
    'update sot_flight_plans.plans set aircraft_id = $2, record = $3::jsonb || jsonb_build_object(' +
      "'submittedBy', record->'submittedBy', 'submittedAt', record->'submittedAt', 'status', record->'status') " +
      'where id = $1',
    [id, record.aircraftId, JSON.stringify(record)],
  );
  return { updated: true };
}

// The status of plan id, its row locked for the change, or null when there is no such plan.
export async function lockPlanStatus(tx: Db, id: number): Promise<string | null> {
  const { rows } = await tx.query<{ status: string | null }>(
    "select record->>'status' as status from sot_flight_plans.plans where id = $1 for update",
    [id],
  );
  const row = rows[0];
  if (row === undefined) return null;
  if (row.status === null) throw new Error(`plan ${String(id)} has no status`);
  return row.status;
}

// Sets plan id's status and statusAt, nothing else of the record.
export async function writePlanStatus(tx: Db, id: number, status: string, at: string): Promise<void> {
  await tx.query(
    "update sot_flight_plans.plans set record = record || jsonb_build_object('status', $2::text, 'statusAt', $3::text) " +
      'where id = $1',
    [id, status, at],
  );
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
