'use strict';

// The plan statuses an item raises for the SOT (DES-STATE-MODEL §5.2 plan, §5.9; STATE-MODEL-PLAN-S2 Task 4, Task 11,
// P6; end review R3a M2). crc-sync is the only sender of the `status` op of `flight-plans.dd1801`.
//   statusMovesOf(item, at)  every change of the item that moves a plan fact carrying a planRef to ACTIVE, CLOSED,
//                     CANCELLED or PURGED (a plan fact change, or a record the item made or removed whole) is one outbox
//                     entry `{ planId, status, at }`: the plan id as text, the status in lower case, `at` the wall ms it
//                     was queued (the SOT stamps its own `statusAt`). AWAITING_CANCEL is crc-sync's own (Task 4).
// The store adds them in the same flight-world.json write as the item (R3a M2: one write, one truth, so a kill between
// two writes cannot leave the world ACTIVE with no `active` queued); plans/status-outbox.js sends them. Pure.

const { planIdOf } = require('../plans/plan-ref.js');
const { OUTBOX_STATUSES } = require('./persist-shapes.js');

const SENT = Object.freeze(Object.fromEntries(OUTBOX_STATUSES.map(s => [s.toUpperCase(), s])));

/** The plan fact before and after a change, or null when the change cannot move one. */
function planPair(change) {
  if (change.ref.type === 'fact' && change.ref.fact === 'plan') return [change.from, change.to];
  if (change.ref.type === 'record') return [change.from?.facts?.plan ?? null, change.to?.facts?.plan ?? null];
  return null;
}

/** @returns {{ planId: string, status: string, at: number }[]} */
function statusMovesOf(item, at) {
  const out = [];
  for (const change of item.changes) {
    const pair = planPair(change);
    if (!pair || !pair[1]) continue;
    const [from, to] = pair;
    const status = Object.hasOwn(SENT, to.state) ? SENT[to.state] : null;
    const planId = planIdOf(to.values.planRef);
    if (status === null || planId === null || from?.state === to.state) continue;
    out.push({ planId, status, at });
  }
  return out;
}

module.exports = { statusMovesOf };
