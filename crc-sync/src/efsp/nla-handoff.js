'use strict';

// The NLA that leaves the Facility (DES-ROLES §4.6, §7): a departure from a Facility with no AP goes to HANDED_OFF and
// its HANDOFF is proposed to the topology's target (`departureHandoff`), in one Mutation, as the Strip's owner. The
// tower holds no HANDOFF grant (D21 is unchanged): the topology is the authority, so the PROPOSE is run through the op
// table (`ctx.run`, which skips the grant), and still meets every check of its own (NOT_IN_TOPOLOGY, the receiver's
// staffing NO_RECEIVING_POSITION, the track and handoff guards). The receiver's ACCEPT is its own press.
//
// No op rolls back: each writes the Strip in place. So the state change's own refusals are checked first, without a
// write; the PROPOSE then sees the Strip at HANDED_OFF (its eligibility gate and the replica's state read it), and a
// refused (or throwing) PROPOSE gets the state field back. Every refusal of a PROPOSE comes before its first write, so
// nothing else was changed and nothing touched (no undo footprint, no delta). On success the Bay follows the new state.

const { pickReceiver } = require('./receiver-pick');
const { offerRefusal } = require('./handoff-offer');

/**
 * The target the press names: the one there is, or the controller's pick of several (never the first). A pick named
 * with one target must be that target (NOT_A_RECEIVER otherwise, never swapped for it: a stale pick is refused).
 */
function _target(handoffTo, toPositionId) {
  const byId = new Map(handoffTo.map(t => [t.positionId, t]));
  const ids = [...byId.keys()];
  const picked = ids.length === 1 && !toPositionId ? { positionId: ids[0] } : pickReceiver(ids, toPositionId);
  return picked.refusal ? picked : { target: byId.get(picked.positionId) };
}

/**
 * @param {object} ctx  StripOps (run, stateChangeRefusal, placement)
 * @param {object} strip  owned by the acting Position (StripOps#dispatch checked it)
 * @param {{toState:string, handoffTo:{facilityId:string, positionId:string}[]}} result  the NLA's (nla-common.js _handOnward)
 * @param {{by:string, toPositionId:string|null}} press
 */
function proposeAcrossFacility(ctx, strip, result, { by, toPositionId }) {
  const picked = _target(result.handoffTo, toPositionId);
  if (picked.refusal) return { ...picked.refusal, strip };
  const refused = ctx.stateChangeRefusal(strip, result.toState);
  if (refused) return refused;

  const fromState = strip.state;
  strip.state = result.toState;
  let proposed;
  try {
    proposed = ctx.run('HANDOFF', strip, {
      kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: picked.target.facilityId, toPositionId: picked.target.positionId,
    }, { by, actingPositionId: strip.ownerPositionId });
  } catch (err) {
    // The in-place state is no touch, so nothing would persist or send it: a throw must not leave the Strip at
    // HANDED_OFF with no link (its NLA would then offer the Drop of a departure never handed off).
    strip.state = fromState;
    throw err;
  }
  if (!proposed.ok) {
    strip.state = fromState;
    return { ...proposed, strip };
  }
  ctx.placement.relocateForImpliedState(strip, result.toState);
  return proposed;
}

/**
 * The press's part of its NLA status (StripOps#nlaStatusFor): the targets, `handoffTo` (the client labels the press from
 * them), or the inhibit the PROPOSE's own offer checks would refuse it with (handoff-offer.js; the press carries no note,
 * so a degraded track is always refused: the departure is handed verbally). Inhibited only when every target refuses,
 * with the first one's reason: one target the PROPOSE takes leaves the press (or the pick) live. The checks see the
 * Strip at `toState`, as the PROPOSE does (proposeAcrossFacility sets it first); an inhibit keeps `handoffTo`, so the
 * disabled press names where it would go.
 * @param {{strip:object, toState:string, flightData:object|null, handoffTo:{facilityId:string, positionId:string}[], steps:boolean}} p
 * @returns {{handoffTo:{facilityId:string, positionId:string}[]}|{inhibited:string, reason:string, handoffTo:object[]}}
 */
function handoffNlaStatus({ strip, toState, flightData, handoffTo, steps }) {
  const targets = handoffTo.map(t => ({ facilityId: t.facilityId, positionId: t.positionId }));
  const atTarget = { ...strip, state: toState };
  const refusals = targets.map(t => offerRefusal({ strip: atTarget, flightData, note: null, steps, receivingFacilityId: t.facilityId, receivingPositionId: t.positionId }));
  if (refusals.length && refusals.every(Boolean)) return { inhibited: refusals[0].detail, reason: refusals[0].reason, handoffTo: targets };
  return { handoffTo: targets };
}

module.exports = { proposeAcrossFacility, handoffNlaStatus };
