// The flight-plans domain (DES-SSOT-P04 §5.1): item dd1801, every active DD1801 plan, one per callsign. Only
// sourcedcs-web sends it. A send files or deletes one plan; the event carries { op, id }, never the record.

import { ok } from '../../answer.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import type { Domain, ItemDef } from '../registry.ts';
import { deletePlans, insertPlan, listPlans } from './store.ts';
import { validateFlightPlanChange, type FlightPlanChange } from './validate.ts';

export const FLIGHT_PLANS_DOMAIN = 'flight-plans';
export const DD1801_ITEM = 'dd1801';

export function createFlightPlansDomain({ now }: { now: () => Date }): Domain {
  const dd1801: ItemDef = {
    senders: new Set(['sourcedcs-web']),
    validate: validateFlightPlanChange,
    async apply(tx, value) {
      const change = value as FlightPlanChange;
      if (change.op === 'delete') {
        const deleted = await deletePlans(tx, [change.id]);
        if (deleted.length === 0) throw new DomainRefusal(404, 'Flight plan not found');
        return { payload: { op: 'delete', id: change.id } };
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
