'use strict';

// Which Facility a wire message is for (docs/adr/0132 §4, DES-ROLES §4.4): its acting Position's. There is no default
// Facility. A message may still name its `facilityId` (old clients, and the client's own routing): named and the same,
// it is that one; named and different, the message is refused FACILITY_MISMATCH. An acting Position no Facility has is
// VALIDATION_ERROR. efsp-set-positions and efsp-resync carry no acting Position and name their Facility themselves
// (efsp-ws.js).

/**
 * @returns {{ facilityId: string } | { refusal: { reason: string, detail: string } }}
 */
function facilityOfMessage(ctx, msg) {
  const acting = msg && msg.actingPositionId;
  const home = ctx.facilityConfig.facilityOf(acting);
  if (!home) return { refusal: { reason: 'VALIDATION_ERROR', detail: `unknown Position ${acting}` } };
  if (msg.facilityId && msg.facilityId !== home) {
    return { refusal: { reason: 'FACILITY_MISMATCH', detail: `${acting} is a Position of ${home}, not ${msg.facilityId}` } };
  }
  return { facilityId: home };
}

module.exports = { facilityOfMessage };
