'use strict';

const opOf = (msg) => (msg.op && typeof msg.op === 'object' ? msg.op : {});

// The frequency ops (docs/adr/0131, 0138). The frequencies are the SOT's now (docs/adr/0171): until the ops send their
// change to the SOT (docs/wip/SSOT-PLAN-P05-FREQ.md Task 6), every op is refused after the gate.
const OP_KINDS = Object.freeze(['SetFrequency', 'ResetFrequency', 'AddFrequency', 'RemoveFrequency']);
const NOT_YET = 'frequency ops move to the SOT (Task 6)';

/**
 * The station frequencies (docs/adr/0171): the gate is "Primary somewhere" (correlation's), then every op is refused
 * VALIDATION_ERROR (`permit`, so the refusal is audited by the metrics tap, docs/adr/0083). The snapshot carries every
 * row (service-frequencies.js); the deltas follow each SOT answer (index.js), not an op.
 */
module.exports = {
  type: 'efsp-frequency-mutation',
  ackType: 'efsp-frequency-ack',
  deltaType: 'efsp-frequency-delta',
  replayKind: 'frequency',
  snapshotKey: 'frequencies',
  opKinds: OP_KINDS,
  subject: (msg) => ({ facilityId: msg.facilityId, key: opOf(msg).key }),
  head: (ctx, msg) => ({ facilityId: msg.facilityId || null }),
  store: (ctx) => ctx.serviceFrequencies,
  noStore: 'no frequencies',

  gate: 'primary-somewhere',
  notHolding: (msg) => `you are not Primary at ${msg.actingPositionId} — sign on to a Position before setting frequencies`,
  permit: () => ({ reason: 'VALIDATION_ERROR', detail: NOT_YET }),

  apply: () => ({ ok: false, reason: 'VALIDATION_ERROR', detail: NOT_YET }),
  rememberId: (result, msg) => msg.facilityId || null,
  fromCached: (ctx, cached) => cached,
  persistWhen: () => false,
  ack: (result) => ({ reason: result.reason, detail: result.detail }),
  broadcasts: () => ({}),

  snapshot: (ctx) => (ctx.serviceFrequencies ? ctx.serviceFrequencies.getAll() : []),
};
