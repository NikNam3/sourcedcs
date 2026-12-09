'use strict';

// A refusal as the session that sent the message may read it (end review R3b M2; docs/wip/DES-STATE-MODEL.md §6.1 read
// scope: what the session's hats see). A refusal never names a flight or a Position the session does not see:
//   heldBy            the other flight (CALLSIGN_IN_USE) is kept only when the session sees that flight
//   by, candidates    who may write, whose approval is missing, the request's addressee or proposer: kept only when the
//                     message's subject is no flight (a place, a create) or a flight the session sees; on a flight it does
//                     not see they would name the Positions working it
// The code and `detail` stay as they are. A refusal object is copied, never changed.

const POSITION_KEYS = Object.freeze(['by', 'candidates']);

/**
 * @param {object} refusal flight/refusal.js's `{ refusal, detail?, by?, candidates?, heldBy? }`
 * @param {{ subjectId: string|null, isFlight: (id) => boolean, sees: (flightId) => boolean }} scope the message's
 *   subject (a flight or place id, the request's subject for an answer, null for a create) and what the session sees
 * @returns {object} the refusal with what the session may not read left out
 */
function scopeRefusal(refusal, scope) {
  const out = { ...refusal };
  if (typeof out.heldBy === 'string' && !scope.sees(out.heldBy)) delete out.heldBy;
  const hidden = typeof scope.subjectId === 'string' && scope.isFlight(scope.subjectId) && !scope.sees(scope.subjectId);
  if (hidden) for (const k of POSITION_KEYS) delete out[k];
  return out;
}

module.exports = { scopeRefusal };
