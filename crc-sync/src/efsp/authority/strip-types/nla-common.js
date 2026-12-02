'use strict';

// Helpers more than one strip-type family's NLA table uses (moved from nla.js, AUTH).

const { runwayInhibitFor } = require('../../runway-status');

/**
 * `now` is required everywhere in this module, and is the mission clock's
 * (docs/adr/0079): every gate here is a time of day a controller reads. It
 * used to default to Date.now(), which is the one answer that is always
 * plausible and, with a mission set at 0240Z and flown at 1900Z, always wrong.
 */
function _requireNow(now) {
  if (!Number.isFinite(now)) throw new TypeError('nla: `now` (mission-clock ms) is required');
}

/** Rule 1's inhibit for this Strip's runway, or null (fail open — see runway-status.js). */
function _runwayInhibit(strip, flightData, ctx) {
  return runwayInhibitFor(strip, flightData, ctx.runwayStatusFor(), { targetRackId: ctx.targetRackId });
}

const NO_RECEIVER = 'no receiving Position present';

/** Present means staffed, or consolidated at a staffed Position (guide §4.5): either can take a Strip handed to it. */
function _present(ctx, positionId) { return ctx.isStaffed(positionId) || !!ctx.consolidatedAt(positionId); }

/**
 * Who a transfer to `role` lands on, for this Strip (docs/adr/0172 §3): `{ positionId }`, `{ choices }` (the controller's
 * pick, every listed Position that is present) or `{ inhibited }`. A Strip whose owner already has the role is KEPT: the
 * receiver is the owner itself, the no-op reassignment a GC holding a HELD departure makes at PUSHBACK (authority/
 * transfers.js leaves such a sender out, so no `receivers` entry names it). Otherwise `ctx.receiverFor(role)` answers from
 * the Strip's Facility and owner; null (the Facility has no Position of the role) and an absent receiver both inhibit.
 * `gated: false` skips the staffing check (FINAL's ON_FINAL: an absent GC refuses the transfer itself, not the NLA).
 * @returns {{positionId:string}|{choices:string[]}|{inhibited:string}}
 */
function _receiver(ctx, role, { gated = true } = {}) {
  const resolved = ctx.ownerRole === role && ctx.ownerPositionId ? { positionId: ctx.ownerPositionId } : ctx.receiverFor(role);
  if (!resolved) return { inhibited: NO_RECEIVER };
  if (resolved.alternate) return { inhibited: 'alternate receivers are fed by the carrier stack only' };
  if (resolved.choices) {
    const choices = gated ? resolved.choices.filter(p => _present(ctx, p)) : [...resolved.choices];
    return choices.length ? { choices } : { inhibited: NO_RECEIVER };
  }
  return !gated || _present(ctx, resolved.positionId) ? { positionId: resolved.positionId } : { inhibited: NO_RECEIVER };
}

/**
 * An NLA transfer to `role`: `{ toState, transferTo: <id>, ...extra }` for one receiver, `{ toState, transferTo: null,
 * transferChoices: [ids], ...extra }` for the controller's pick (board/ops/invoke-nla.js takes it from `op.toPositionId`),
 * `{ inhibited, ...inhibitExtra }` when none is present. Never a first pick.
 */
function _handTo(ctx, role, { toState, ...extra }, { gated = true, inhibitExtra = {} } = {}) {
  const r = _receiver(ctx, role, { gated });
  if (r.inhibited) return { inhibited: r.inhibited, ...inhibitExtra };
  if (r.choices) return { toState, transferTo: null, transferChoices: r.choices, ...extra };
  return { toState, transferTo: r.positionId, ...extra };
}

/** Whether a receiver of `role` is present for this Strip (a carrier handoff offered beside the NLA, cv-launch.js). */
function _receiverPresent(ctx, role) { return !_receiver(ctx, role).inhibited; }

module.exports = { _requireNow, _runwayInhibit, _handTo, _receiverPresent, NO_RECEIVER };
