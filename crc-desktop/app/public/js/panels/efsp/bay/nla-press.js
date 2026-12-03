'use strict';

// What pressing the NLA button does (ADR 0172 §3, DES-ROLES §4.2a). crc-sync's `strip.nla` names the one receiver of a
// transfer (`transferTo`), or, when the facility file lists several, `transferChoices: [positionId…]`: then the press
// is the controller's pick (bay/popovers/receiver-pick.js), and the chosen Position goes out as InvokeNla's
// `toPositionId`. Never the first; no choice sends nothing. Pure, a leaf module: it imports nothing.

/**
 * The Facility a choice the topology does not know is listed under. It is kept, never dropped: the server offered it,
 * and only the server says whether it takes it. Not a Facility id; it only heads that group in the picker (last).
 */
export const UNKNOWN_FACILITY = 'Unknown Facility';

const _choicesOf = (status) => (status && Array.isArray(status.transferChoices) && status.transferChoices.length
  ? status.transferChoices : null);

/** `{ pick: [ids] }` when the status asks the controller to choose (nothing is sent), else `{ send: <InvokeNla op> }`. */
export function nlaPress(status) {
  const choices = _choicesOf(status);
  return choices ? { pick: [...choices] } : { send: { kind: 'InvokeNla' } };
}

/** The InvokeNla op for the controller's choice, or null when the status offers no such choice. */
export function nlaPickOp(status, toPositionId) {
  const choices = _choicesOf(status);
  return choices && toPositionId && choices.includes(toPositionId) ? { kind: 'InvokeNla', toPositionId } : null;
}

/** The choices as the receiver picker's targets (`{ facilityId, positionId }`, in the server's order); `facilityOf` answers null for an unknown one. */
export function transferChoiceTargets(choices, facilityOf) {
  return (Array.isArray(choices) ? choices : []).map(positionId => ({
    facilityId: facilityOf(positionId) || UNKNOWN_FACILITY, positionId,
  }));
}

/**
 * The label of a press that hands the Strip to another Facility (crc-sync's `strip.nla.handoffTo`, a field with no AP):
 * "Hand Off to <id>" for one target, "Hand Off…" for several (the picker names it). null when the press is not one.
 */
export function handoffPressLabel(status) {
  const to = status && Array.isArray(status.handoffTo) ? status.handoffTo : [];
  if (!to.length) return null;
  return to.length === 1 ? `Hand Off to ${to[0].positionId}` : 'Hand Off…';
}

/**
 * The label of an in-Facility transfer press, `<verb> to <id>` (DES-ROLES §4.7, slice 6): the server's `transferTo`, or,
 * when the press is inhibited, its `transferTargets` (whom it would go to) when that names one Position. Several (the
 * picker's `transferChoices`), none, or no status: `<verb>…`, never a guessed Position.
 */
export function transferPressLabel(status, verb) {
  if (status && typeof status.transferTo === 'string' && status.transferTo) return `${verb} to ${status.transferTo}`;
  const would = status && status.inhibited && Array.isArray(status.transferTargets) ? status.transferTargets : [];
  return would.length === 1 ? `${verb} to ${would[0]}` : `${verb}…`;
}
