'use strict';

// The boot half of "an airspace change survives a crash exactly once" (docs/adr/0081, 0083; ADR 0098 §10): an airspace
// line audited in the Mutation log but never persisted to efsp-stores.json (a crash between the two) gets one
// NotPersisted marker, so the log says that line never took effect. Judged on the revisions the line recorded
// (AirspaceStore#hasApplied). The log stays append-only, and a line an earlier boot marked is not marked again.
// Wall time (`wallAt`, `persistedWallAt`) because that is what the log's retention and readSince use; the marker's `at`
// is mission time like every other entry.

const log = require('../log').logger('efsp');

const LOG_TAIL_SLACK_MS = 60 * 1000;

/** @returns {number} markers written */
function reconcileAirspaceLogTail(mutationLog, persistedWallAt, clock, airspaceStore) {
  if (!mutationLog || !Number.isFinite(persistedWallAt)) return 0;
  const lines = [];
  const marked = new Set();
  for (const e of mutationLog.readSince(persistedWallAt - LOG_TAIL_SLACK_MS)) {
    if (!e) continue;
    const cmid = e.clientMutationId;
    if (e.op === 'NotPersisted') { if (e.airspaceId) marked.add(cmid); continue; }
    if (e.ok === false || !e.theater || e.stripId || e.actorId === 'system' || e.source === 'wire') continue;
    if (typeof cmid === 'string' && cmid !== '' && !airspaceStore.hasApplied(e)) lines.push(e);
  }
  let written = 0;
  for (const e of lines) {
    if (marked.has(e.clientMutationId)) continue;
    mutationLog.record({
      op: 'NotPersisted', clientMutationId: e.clientMutationId, airspaceId: e.airspaceId, theater: e.theater, voids: e.op,
      reason: 'CRASH_BEFORE_PERSIST', actorId: 'system', actingPositionId: null, at: clock.now(),
    });
    written += 1;
  }
  if (written) log.warn('audited airspace changes never reached efsp-stores.json (a crash before persist): marked NotPersisted', { written });
  return written;
}

module.exports = { reconcileAirspaceLogTail };
