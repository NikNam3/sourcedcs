'use strict';

// The last SOT answer of `flight-plans.dd1801`, by plan id (STATE-MODEL-PLAN-S2 Task 11). In memory only: after a
// restart it is empty until the SOT answers.
//   take(answer)   a fresh answer (OK, not old, a list) replaces what is known: every plan in it is stored, a stored
//                  plan it no longer holds is kept with `gone: true` (its last data: the filed block and the purge still
//                  read it), and a gone plan nothing needs any more is dropped by `forget`. A stale answer (old, NONE,
//                  none) changes no data: only `fresh()` turns false, so nothing posts, amends or cancels from it
//                  (ADR 0175's poster: a stale answer still purges)
//   get(planId)    `{ plan, gone }` or null
//   plans()        every plan the last fresh answer held
//   byCallsign(c)  those with the callsign (as a record keeps it, engine/callsigns.js) whose status is open (mid review
//                  R2 M3: `submitted` or `active`)
// Plans are the SOT's records: never changed here.

const { planIdOfPlan, OPEN_STATUSES } = require('./plan-ref.js');
const { callsignOf } = require('../../flight/engine/callsigns.js');

/** Whether an answer is fresh: OK, not old, with a list. */
const isFresh = (answer) => !!answer && answer.state === 'OK' && !answer.old && Array.isArray(answer.value);

function createFiledCache() {
  let entries = new Map();   // planId -> { plan, gone }
  let fresh = false;

  function take(answer) {
    fresh = isFresh(answer);
    if (!fresh) return false;
    const next = new Map();
    for (const plan of answer.value) {
      const id = plan && typeof plan === 'object' ? planIdOfPlan(plan) : null;
      if (id !== null) next.set(id, { plan, gone: false });
    }
    for (const [id, e] of entries) if (!next.has(id)) next.set(id, { plan: e.plan, gone: true });
    entries = next;
    return true;
  }

  const live = () => [...entries.values()].filter(e => !e.gone).map(e => e.plan);

  return {
    take,
    fresh: () => fresh,
    get: (planId) => entries.get(planId) ?? null,
    plans: live,
    byCallsign: (callsign) => {
      const want = callsignOf(callsign);
      return want === null ? [] : live().filter(p => callsignOf(p.aircraftId) === want && OPEN_STATUSES.includes(p.status));
    },
    /** Drop the gone plans `keep(planId)` answers false for. */
    forget(keep) {
      for (const [id, e] of entries) if (e.gone && !keep(id)) entries.delete(id);
    },
  };
}

module.exports = { createFiledCache, isFresh };
