// The flight-plans domain (DES-SSOT-P04 §5.1): item dd1801, every DD1801 plan, one open plan per callsign. Two
// senders, per operation (DES-STATE-MODEL §5.9): sourcedcs-web files, amends (DES-V26 §3: same id, filer and filing
// time kept, amendedAt set) or deletes one plan; crc-sync sends one plan's status (status.ts: status and statusAt
// set, amendedAt never). Only a submitted plan is amended: once ATC holds it, activated or ended, the website no
// longer changes it (ATC amends an active plan by clearance, not by a refile; supervisor ruling). A delete is
// refused while the plan is active (AIM 5-1-15: an active IFR plan is closed or cancelled through ATC, not removed;
// Q24) and allowed in every other status. The event carries { op, id }, never the record.

import { ok } from '../../answer.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import type { Domain, ItemDef } from '../registry.ts';
import { canFollow, PLAN_OPS } from './status.ts';
import { deletePlans, insertPlan, listPlans, lockPlanStatus, updatePlan, writePlanStatus } from './store.ts';
import { validateFlightPlanChange, type FlightPlanChange } from './validate.ts';

export const FLIGHT_PLANS_DOMAIN = 'flight-plans';
export const DD1801_ITEM = 'dd1801';

const WEB = 'sourcedcs-web';
const CRC_SYNC = 'crc-sync';

export function createFlightPlansDomain({ now }: { now: () => Date }): Domain {
  const dd1801: ItemDef = {
    senders: new Set([WEB, CRC_SYNC]),
    ops: PLAN_OPS,
    opSenders: { file: new Set([WEB]), amend: new Set([WEB]), delete: new Set([WEB]), status: new Set([CRC_SYNC]) },
    validate: validateFlightPlanChange,
    async apply(tx, value) {
      const change = value as FlightPlanChange;
      if (change.op === 'status') {
        const current = await lockPlanStatus(tx, change.id);
        if (current === null) throw new DomainRefusal(404, 'Flight plan not found');
        if (!canFollow(change.status, current)) {
          throw new DomainRefusal(409, `status ${change.status} cannot follow ${current}`);
        }
        await writePlanStatus(tx, change.id, change.status, now().toISOString());
        return { payload: { op: 'status', id: change.id } };
      }
      if (change.op === 'delete') {
        const current = await lockPlanStatus(tx, change.id);
        if (current === null) throw new DomainRefusal(404, 'Flight plan not found');
        if (current === 'active') throw new DomainRefusal(409, 'plan is active');
        const deleted = await deletePlans(tx, [change.id]);
        if (deleted.length === 0) throw new DomainRefusal(404, 'Flight plan not found');
        return { payload: { op: 'delete', id: change.id } };
      }
      if (change.op === 'amend') {
        const current = await lockPlanStatus(tx, change.id);
        if (current === null) throw new DomainRefusal(404, 'Flight plan not found');
        if (current !== 'submitted') throw new DomainRefusal(409, `plan is ${current}`);
        const amended = await updatePlan(tx, change.id, { ...change.plan, amendedAt: now().toISOString() });
        if (!amended.updated) {
          if (amended.existingId === null) throw new DomainRefusal(404, 'Flight plan not found');
          throw new DomainRefusal(
            409,
            `An active flight plan already exists for callsign ${change.plan.aircraftId} ` +
              `(FPL-${String(amended.existingId)}).`,
          );
        }
        return { payload: { op: 'amend', id: change.id }, result: { id: change.id } };
      }
      const record = { ...change.plan, submittedAt: now().toISOString(), status: 'submitted' };
      const filed = await insertPlan(tx, record);
      if (!filed.inserted) {
        throw new DomainRefusal(
          409,
          `An active flight plan already exists for callsign ${record.aircraftId} (FPL-${String(filed.existingId)}). ` +
            'Delete it before filing a new one.',
        );
      }
      return { payload: { op: 'file', id: filed.id }, result: { id: filed.id } };
    },
    async read(db) {
      return ok(await listPlans(db), now());
    },
  };
  return { name: FLIGHT_PLANS_DOMAIN, items: { [DD1801_ITEM]: dd1801 } };
}
