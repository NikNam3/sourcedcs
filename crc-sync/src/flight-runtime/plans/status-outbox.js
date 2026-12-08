'use strict';

// The plan status back to the SOT (DES-STATE-MODEL §5.2 plan, §5.9: H211; STATE-MODEL-PLAN-S2 Task 4, Task 11, P6;
// Review Focus 4). crc-sync is the only sender of the `status` op of `flight-plans.dd1801`.
//   statusMovesOf(item, at)  every change of the item that moves a plan fact carrying a planRef to ACTIVE, CLOSED,
//                     CANCELLED or PURGED (a plan fact change, or a record the item made or removed whole) is one entry
//                     `{ planId, status, at }`: the plan id as text, the status in lower case, `at` the wall ms it was
//                     queued (the SOT stamps its own `statusAt`). AWAITING_CANCEL is crc-sync's own (Task 4).
//   createStatusOutbox(d)  `enqueue(entry)` adds to the store's outbox (persisted in flight-world.json beside the world)
//                     and starts a send; `kick()` sends the oldest entry when none is in flight and no retry is waiting.
//                     One send at a time, in order. 200: the entry goes. 400, 404, 409 cannot succeed (a bad body, a plan
//                     the SOT no longer has, an order the SOT refuses: a repeated status, an undo moving a plan back): the
//                     entry goes with one log line (Task 4). Anything else (0 unreachable, 403, 5xx) is retried 30 s later,
//                     logged once per run of failures. Without a SOT nothing is sent and the entries wait.
// A send is never awaited by anyone: an entry never waits for the SOT (DES §5.9 "never blocks the flight").

const { planIdOf } = require('./plan-ref.js');
const { OUTBOX_STATUSES } = require('../store/persist-shapes.js');

const DOMAIN = 'flight-plans';
const ITEM = 'dd1801';
const DROPPED = Object.freeze([400, 404, 409]);
const RETRY_MS = 30000;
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

/** @param {{ store, sot: { send }|null, wallClock: { now() }, log: { warn } }} d */
function createStatusOutbox({ store, sot, wallClock, log }) {
  let sending = false;
  let retryAt = 0;
  let failing = false;

  function settle(entry, result) {
    sending = false;
    const code = result && Number.isInteger(result.status) ? result.status : 0;
    if (result && result.ok) {
      failing = false;
      store.outbox.remove(entry.id);
    } else if (DROPPED.includes(code)) {
      log.warn('plan status dropped: the SOT refused it', { planId: entry.planId, status: entry.status, code, error: result.error });
      store.outbox.remove(entry.id);
    } else {
      retryAt = wallClock.now() + RETRY_MS;
      if (!failing) log.warn('plan status not sent: retrying every 30 s', { planId: entry.planId, status: entry.status, code, error: result?.error });
      failing = true;
      return;
    }
    kick();
  }

  function kick() {
    if (!sot || sending || wallClock.now() < retryAt) return;
    const [next] = store.outbox.list();
    if (!next) return;
    sending = true;
    const body = { op: 'status', id: Number(next.planId), status: next.status };
    Promise.resolve()
      .then(() => sot.send(DOMAIN, ITEM, body))
      .then(r => r, err => ({ ok: false, status: 0, error: err && err.message }))
      .then(r => settle(next, r));
  }

  function enqueue(entry) {
    store.outbox.add(entry);
    kick();
  }

  return { enqueue, kick };
}

module.exports = { createStatusOutbox, statusMovesOf, RETRY_MS };
