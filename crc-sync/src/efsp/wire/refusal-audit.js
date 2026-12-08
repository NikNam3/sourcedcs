'use strict';

// Every Mutation is recorded, refusals included (docs/adr/0083): a store logs what reaches it, and a refusal the kept
// families make before their store (the skeleton's gate, crc-sync's own INTERNAL_ERROR) comes back marked `unaudited`.
// This writes those to the Mutation log, once each. It was the metrics tap's job until the tap went with the metrics
// (STATE-MODEL-PLAN-S2 Task 15, 1A); the audit stays.

const SUBJECT_KEYS = Object.freeze(['airspaceId']);

/**
 * @param {{ mutationLog: object, clock: {now:()=>number} }} ctx the kept EFSP context
 * @param {{controllerId?:string}|null} session
 * @param {object} msg the inbound message
 * @param {{ ack: object, unaudited?: boolean }} result the skeleton's outcome
 */
function auditRefusal(ctx, session, msg, result) {
  if (!result || result.unaudited !== true || !result.ack || result.ack.ok !== false) return;
  const { ack } = result;
  const subject = {};
  for (const k of SUBJECT_KEYS) if (msg[k] !== undefined) subject[k] = msg[k];
  ctx.mutationLog.record({
    clientMutationId: msg.clientMutationId === undefined ? null : msg.clientMutationId,
    type: msg.type,
    op: (msg.op && msg.op.kind) || null,
    ...subject,
    facilityId: ack.facilityId || msg.facilityId || null,
    actingPositionId: msg.actingPositionId || null,
    actorId: (session && session.controllerId) || null,
    at: ctx.clock.now(),
    ok: false,
    reason: ack.reason || 'UNKNOWN',
    detail: ack.detail || null,
    source: 'wire',
  });
}

/** Audits a family's outcome now, or when its `later` settles (an asynchronous family's). Returns `outcome` unchanged. */
function audited(ctx, session, msg, outcome) {
  if (outcome && outcome.later) outcome.later.then((settled) => auditRefusal(ctx, session, msg, settled), () => {});
  else auditRefusal(ctx, session, msg, outcome);
  return outcome;
}

module.exports = { auditRefusal, audited };
