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
