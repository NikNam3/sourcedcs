// The hourly expiry of flight plans (DES-SSOT-P04 §5.1): a plan whose DOF (field 18) is more than 2 days before the
// wall clock goes, as sourcedcs-web's rule did; a plan with no DOF stays. It is an internal change by app sot:
// one change { op: 'expire', ids } on flight-plans.dd1801, or none at all when no plan is due.

import { recordChange } from '../../changes.ts';
import { SOT_APP_ID } from '../../config.ts';
import type { Db } from '../../db/db.ts';
import type { Hub } from '../../stream/hub.ts';
import { topicOf } from '../registry.ts';
import { DD1801_ITEM, FLIGHT_PLANS_DOMAIN } from './domain.ts';
import { deletePlans, listPlans } from './store.ts';
import { parseDof } from './validate.ts';

const KEEP_MS = 2 * 24 * 60 * 60 * 1000;

// Thrown inside the transaction when every due plan was deleted meanwhile, so it rolls back and commits nothing.
class NothingToExpire extends Error {}

// Answers how many plans went.
export async function expireFlightPlans(db: Db, hub: Pick<Hub, 'publish'>, now: () => Date): Promise<number> {
  const cutoff = now().getTime() - KEEP_MS;
  const due = (await listPlans(db))
    .filter((plan) => {
      const dof = parseDof(typeof plan.otherInfo === 'string' ? plan.otherInfo : '');
      return dof !== null && dof.getTime() < cutoff;
    })
    .map((plan) => plan.id);
  if (due.length === 0) return 0;
  let gone = 0;
  try {
    await recordChange(db, {
      topic: topicOf(FLIGHT_PLANS_DOMAIN, DD1801_ITEM),
      app: SOT_APP_ID,
      actor: { sub: null, name: null },
      body: { op: 'expire', ids: due },
      apply: async (tx) => {
        const ids = await deletePlans(tx, due);
        if (ids.length === 0) throw new NothingToExpire();
        gone = ids.length;
        return { payload: { op: 'expire', ids } };
      },
      hub,
    });
  } catch (error) {
    if (error instanceof NothingToExpire) return 0;
    throw error;
  }
  return gone;
}
