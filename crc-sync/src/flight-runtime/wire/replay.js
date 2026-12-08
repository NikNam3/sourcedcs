'use strict';

// The flight wire's replay cache (STATE-MODEL-PLAN-S2 Task 12 fix; docs/adr/0081 idempotency, ported from
// src/efsp/sync/replay-cache.js). A message whose clientMutationId was already handled for the same controller applies
// nothing and answers the first ack's outcome. Keyed by the authenticated controller (`session.controllerId`, the hub's
// user name) and the clientMutationId, so a reconnect keeps it; memory only, like the old families' cache (a restart
// loses it: decisions S-W3d, L27-Q3 (a)). The old limits: at most REPLAY_CAP entries (the oldest goes first) and
// REPLAY_TTL_MS, the old Board's retry window ("a client that lost its ack to a crash retries within seconds of
// reconnecting; ten minutes covers a restart and a slow reconnect"). Wall time: a retry window is a storage lifetime,
// not a time a controller reads (ADR 0079's exception). A non-text controller or clientMutationId is never cached.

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

module.exports = { createReplayCache, REPLAY_CAP, REPLAY_TTL_MS };
