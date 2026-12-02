'use strict';

// The checks a coordination PROPOSE makes at the offer that write nothing and read only the flight data and the
// receiver: the track-degradation soft interlock (guide §4.6 rule 5, docs/adr/0019) and, for a HANDOFF, the handoff
// guards at the offer (docs/adr/0122 §6). One function for the PROPOSE (board/coordination.js, which decides) and the
// cross-Facility DEPARTED press's NLA status (nla-handoff.js, which only reports), so both say the same.

const { trackDegradationRefusal } = require('./board/strip-util');
const { handoffGuardRefusal } = require('./handoff-guards');

/**
 * @param {{strip:object, flightData:object|null, note:string|null|undefined, steps:boolean,
 *   receivingFacilityId:string, receivingPositionId:string}} p  `steps`: the primitive is a HANDOFF (control model STEPS)
 * @returns {{ok:false, reason:string, detail:string, strip:object}|null}
 */
function offerRefusal({ strip, flightData, note, steps, receivingFacilityId, receivingPositionId }) {
  const degradation = trackDegradationRefusal(flightData, note, strip);
  if (degradation) return degradation;
  if (!steps) return null;
  const guard = handoffGuardRefusal({ phase: 'OFFER', strip, flightData, receivingFacilityId, receivingPositionId });
  return guard ? { ok: false, reason: guard.reason, detail: guard.detail, strip } : null;
}

module.exports = { offerRefusal };
