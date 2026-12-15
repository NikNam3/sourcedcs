'use strict';

// A refusal as the session that sent the message may read it (end review R3b M2; docs/wip/DES-STATE-MODEL.md §6.1 read
// scope: what the session's hats see). A refusal never names a flight or a Position the session does not see:
//   heldBy            the other flight (CALLSIGN_IN_USE) is kept only when the session sees that flight; else the
//                     detail is "callsign in use" too
//   CODE_IN_USE       the engine's detail "<code> is held by <flight id>" (engine/create.js, facts/clearance.js) becomes
//                     "code <code> in use by <callsign>" when the session sees the holder, else "code <code> in use"
//                     (a detail of another form: "code in use"). The engine keeps its words; the wire scopes them
//   by, candidates, entries   who may write, whose approval is missing, the request's addressee or proposer: kept only when the
//                     message's subject is no flight (a place, a create) or a flight the session sees; on a flight it does
//                     not see they would name the Positions working it
// The code stays; `detail` stays but for the two codes above. A refusal object is copied, never changed.

const POSITION_KEYS = Object.freeze(['by', 'candidates', 'entries']);
const HELD_CODE = /^(\S+) is held by (\S+)$/;

/** CODE_IN_USE's detail as the session may read it (see the head). */
function codeDetail(detail, scope) {
  const m = typeof detail === 'string' ? HELD_CODE.exec(detail) : null;
  if (!m) return 'code in use';
  const [, code, holder] = m;
  const callsign = scope.sees(holder) ? scope.callsignOf(holder) : null;
  return callsign ? `code ${code} in use by ${callsign}` : `code ${code} in use`;
}

/**
 * @param {object} refusal flight/refusal.js's `{ refusal, detail?, by?, candidates?, heldBy? }`
 * @param {{ subjectId: string|null, isFlight: (id) => boolean, sees: (flightId) => boolean,
 *   callsignOf: (flightId) => string|null }} scope the message's subject (a flight or place id, the request's subject for
 *   an answer, null for a create), what the session sees, and a flight's callsign
 * @returns {object} the refusal with what the session may not read left out
 */
function scopeRefusal(refusal, scope) {
  const out = { ...refusal };
  if (typeof out.heldBy === 'string' && !scope.sees(out.heldBy)) {
    delete out.heldBy;
    if (out.refusal === 'CALLSIGN_IN_USE') out.detail = 'callsign in use';
  }
  if (out.refusal === 'CODE_IN_USE') out.detail = codeDetail(out.detail, scope);
  const hidden = typeof scope.subjectId === 'string' && scope.isFlight(scope.subjectId) && !scope.sees(scope.subjectId);
  if (hidden) for (const k of POSITION_KEYS) delete out[k];
  return out;
}

module.exports = { scopeRefusal };
