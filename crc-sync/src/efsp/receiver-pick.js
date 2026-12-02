'use strict';

// The controller's pick of a receiver (docs/adr/0172 §3): where the facility file lists several Positions for a hand-off
// (`receivers.<sender>.<role>: [ids]`), the op names one (`toPositionId`) and the server takes it only from the list.
// Never the first one: a missing pick is RECEIVER_REQUIRED, one outside the list NOT_A_RECEIVER (refusal-codes.js).

/**
 * @param {string[]} choices  the Positions the hand-off may go to
 * @param {string|null|undefined} toPositionId  the op's pick
 * @returns {{positionId:string}|{refusal:{ok:false, reason:string, detail:string}}}
 */
function pickReceiver(choices, toPositionId) {
  const list = choices.join(', ');
  if (!toPositionId) return { refusal: { ok: false, reason: 'RECEIVER_REQUIRED', detail: `hand to one of ${list}` } };
  if (!choices.includes(toPositionId)) return { refusal: { ok: false, reason: 'NOT_A_RECEIVER', detail: `${toPositionId} is not one of ${list}` } };
  return { positionId: toPositionId };
}

module.exports = { pickReceiver };
