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
 * receiver is the owner itself, the no-op reassignment a GC already holding a departure would make at READY (authority/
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
 * Whom a transfer to `role` would go to were they present (DES-ROLES §4.7), so an inhibited press is labelled with it:
 * the owner when it has the role, the one Position of the role, or the `receivers` list, staffing ignored; `[]` when the
 * Facility has none, or for the carrier's alternate lanes (fed by the stack only).
 * @returns {string[]}
 */
function _wouldGoTo(ctx, role) {
  if (ctx.ownerRole === role && ctx.ownerPositionId) return [ctx.ownerPositionId];
  const resolved = ctx.receiverFor(role);
  if (!resolved || resolved.alternate) return [];
  return resolved.choices ? [...resolved.choices] : [resolved.positionId];
}

/**
 * An NLA transfer to `role`: `{ toState, transferTo: <id>, ...extra }` for one receiver, `{ toState, transferTo: null,
 * transferChoices: [ids], ...extra }` for the controller's pick (board/ops/invoke-nla.js takes it from `op.toPositionId`),
 * `{ inhibited, transferTargets: [ids], ...inhibitExtra }` when none is present (`_wouldGoTo`). Never a first pick.
 */
function _handTo(ctx, role, { toState, ...extra }, { gated = true, inhibitExtra = {} } = {}) {
  const r = _receiver(ctx, role, { gated });
  if (r.inhibited) return { inhibited: r.inhibited, transferTargets: _wouldGoTo(ctx, role), ...inhibitExtra };
  if (r.choices) return { toState, transferTo: null, transferChoices: r.choices, ...extra };
  return { toState, transferTo: r.positionId, ...extra };
}

/**
 * A transfer to `role` that leaves the Facility when the Facility has none (DES-ROLES §4.6, §7): with a receiver of the
 * role it is `_handTo`'s. Without one (`receiverFor(role)` null, the owner not of the role), the topology's targets for
 * the owner and this strip type (`ctx.handoffTargets`, `departureHandoff`) make it a cross-Facility HANDOFF:
 * `{ toState, handoffTo: [{facilityId, positionId}] }`, with `transferChoices: [ids]` when there are several (the
 * controller's pick, efsp/nla-handoff.js). Only a target that is present counts (`_present`: staffed, or consolidated at
 * a staffed Position, in its own Facility, which the Position stores answer for), as `_receiver` does: none present inhibits,
 * still naming every topology target as `handoffTo` so the disabled press is labelled with where it would go.
 */
function _handOnward(ctx, role, stripType, { toState, ...extra }) {
  if (ctx.ownerRole === role || ctx.receiverFor(role) !== null) return _handTo(ctx, role, { toState, ...extra });
  const targets = ctx.handoffTargets(stripType).map(t => ({ facilityId: t.facilityId, positionId: t.positionId }));
  const handoffTo = targets.filter(t => _present(ctx, t.positionId));
  if (!handoffTo.length) return targets.length ? { inhibited: NO_RECEIVER, handoffTo: targets } : { inhibited: NO_RECEIVER };
  return handoffTo.length > 1
    ? { toState, handoffTo, transferChoices: handoffTo.map(t => t.positionId), ...extra }
    : { toState, handoffTo, ...extra };
}

/** Whether a receiver of `role` is present for this Strip (a carrier handoff offered beside the NLA, cv-launch.js). */
function _receiverPresent(ctx, role) { return !_receiver(ctx, role).inhibited; }

module.exports = { _requireNow, _runwayInhibit, _handTo, _handOnward, _receiverPresent, NO_RECEIVER };
