'use strict';

// The one replay cache of every request/answer wire (the flight, airspace, frequency and FILE wires; docs/adr/0081
// idempotency; STATE-MODEL-PLAN-S2 Task 12). A message whose clientMutationId was already handled for the same controller applies
// nothing and answers the first ack's outcome. Keyed by the authenticated controller (`session.controllerId`, the hub's
// user name) and the clientMutationId, so a reconnect keeps it; memory only, like the old families' cache (a restart
// loses it: decisions S-W3d, L27-Q3 (a)). The old limits: at most REPLAY_CAP entries (the oldest goes first) and
// REPLAY_TTL_MS, the old Board's retry window ("a client that lost its ack to a crash retries within seconds of
// reconnecting; ten minutes covers a restart and a slow reconnect"). Wall time: a retry window is a storage lifetime,
// not a time a controller reads (ADR 0079's exception). A non-text controller or clientMutationId is never cached.

const log = require('../log').logger('wire');

const INTERNAL_ERROR = Object.freeze({ refusal: 'INTERNAL_ERROR', detail: 'internal error: the change was not made' });
const REPLAY_CAP = 5000;
const REPLAY_TTL_MS = 10 * 60 * 1000;

const isText = (x) => typeof x === 'string' && x.length > 0;

/**
 * @param {{ wallClock: { now() }, cap?: number, ttlMs?: number }} deps
 * @returns {{ get(controllerId, cmid): object|null, set(controllerId, cmid, outcome): void, readonly size: number }}
 */
function createReplayCache({ wallClock, cap = REPLAY_CAP, ttlMs = REPLAY_TTL_MS }) {
  if (!wallClock || typeof wallClock.now !== 'function') throw new Error('createReplayCache: wallClock is required');
  const map = new Map();   // key -> { outcome, at }, insertion (= wall time) order
  const keyOf = (who, cmid) => (isText(who) && isText(cmid) ? JSON.stringify([who, cmid]) : null);

  /** Drops the entries past the TTL (from the oldest) and past the cap. */
  function prune(now) {
    for (const [k, e] of map) {
      if (now - e.at <= ttlMs) break;
      map.delete(k);
    }
    while (map.size > cap) map.delete(map.keys().next().value);
  }

  return {
    get(who, cmid) {
      const k = keyOf(who, cmid);
      if (k === null) return null;
      prune(wallClock.now());
      return map.get(k)?.outcome ?? null;
    },
    set(who, cmid, outcome) {
      const k = keyOf(who, cmid);
      if (k === null) return;
      const now = wallClock.now();
      map.delete(k);
      map.set(k, { outcome: Object.freeze(structuredClone(outcome)), at: now });
      prune(now);
    },
    get size() { return map.size; },
  };
}

/**
 * A change whose answer comes later (a SOT round trip): made once per controller and clientMutationId however often it is
 * sent. A repeat while the first is still under way waits for the same outcome; once settled the replay cache answers.
 * @param {{ wallClock: { now() } }} deps
 * @returns {(controllerId: string, clientMutationId: string|null, make: () => Promise<object>) => Promise<object>}
 *   `make` is called only for the first sending; its outcome is remembered (a clientMutationId that is not text never is)
 */
function createAnsweredOnce({ wallClock }) {
  const answered = createReplayCache({ wallClock });
  const underWay = new Map();   // [controller, clientMutationId] -> the promise of its outcome
  // A throw is a server fault, not a refusal of the request: answered INTERNAL_ERROR, logged, never remembered, so a
  // repeat is made again (the flight wire's guard, R3b M3).
  const guarded = (make) => Promise.resolve().then(make).catch((e) => {
    log.error('a change threw: answered INTERNAL_ERROR', { error: e && e.message, stack: e && e.stack });
    return { ok: false, refusal: INTERNAL_ERROR, unremembered: true };
  });
  return function answerOnce(who, cmid, make) {
    if (!isText(who) || !isText(cmid)) return guarded(make);
    const known = answered.get(who, cmid);
    if (known) return Promise.resolve(known);
    const key = JSON.stringify([who, cmid]);
    if (underWay.has(key)) return underWay.get(key);
    const making = guarded(make).then((outcome) => {
      if (outcome.unremembered) { const { unremembered, ...rest } = outcome; return rest; }
      answered.set(who, cmid, outcome);
      return outcome;
    }).finally(() => underWay.delete(key));
    underWay.set(key, making);
    return making;
  };
}

module.exports = { createReplayCache, createAnsweredOnce, REPLAY_CAP, REPLAY_TTL_MS };
