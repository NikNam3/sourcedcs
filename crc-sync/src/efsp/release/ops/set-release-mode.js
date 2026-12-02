'use strict';

// SetReleaseMode (docs/adr/0174, DES-RELEASE-2 §3.2): a release Position of a field sets a runway end's switch, AUTO (the
// standing release, the default) or ON_REQ ("releases required"). ON_REQ -> AUTO answers every request of that end still
// open or held RELEASED, `standing: true`, by the Position that set the switch: an audited standing release, which stays
// if the switch goes back. AUTO -> ON_REQ needs nothing here: a flight not yet cleared for takeoff follows the switch.

const { MODES, OPEN_REQUEST_STATES } = require('../release-gate');

function airfieldWithIcao(ctx, icao) {
  for (const facilityId of ctx.facilityConfig.getFacilityIds()) {
    const airfield = ctx.releasePositions.airfieldOf(facilityId);
    if (airfield && airfield.airportIcao === icao) return { facilityId, ...airfield };
  }
  return null;
}

module.exports = function setReleaseMode(ctx, { actingPositionId, op, by }) {
  const subject = { airportIcao: op.airportIcao || null, runwayEnd: op.runwayEnd || null };
  const airfield = typeof op.airportIcao === 'string' ? airfieldWithIcao(ctx, op.airportIcao) : null;
  if (!airfield) return { ok: false, reason: 'NOT_FOUND', detail: `no field ${JSON.stringify(op.airportIcao)} has a tower here`, subject };
  if (!airfield.runwayEnds.includes(op.runwayEnd)) return { ok: false, reason: 'VALIDATION_ERROR', detail: `${op.airportIcao} has no runway end ${JSON.stringify(op.runwayEnd)}`, subject };
  if (!MODES.includes(op.mode)) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'mode is AUTO or ON_REQ', subject };
  const facilityId = ctx.facilityConfig.facilityOf(actingPositionId);
  if (!ctx.releasePositions.isReleasePositionOf(ctx.releasePositions.releasePositionsOfAirfield(airfield.facilityId), facilityId, actingPositionId)) {
    return { ok: false, reason: 'NOT_RELEASE_POSITION', detail: `${actingPositionId} is not where ${op.airportIcao}'s departures are released`, subject };
  }
  const wasOnReq = ctx.releaseStore.modeOf(op.airportIcao, op.runwayEnd) === 'ON_REQ';
  const changed = ctx.releaseStore.setMode(op.airportIcao, op.runwayEnd, op.mode);
  const standing = [];
  if (changed && wasOnReq && op.mode === 'AUTO') {
    const answeredBy = { facilityId, positionId: actingPositionId };
    for (const r of ctx.releaseStore.getAll()) {
      if (r.airportIcao !== op.airportIcao || r.runwayEnd !== op.runwayEnd || !OPEN_REQUEST_STATES.includes(r.state)) continue;
      const w = ctx.flightDataStore.setDepartureRelease(r.flightDataId, { departureRelease: 'RELEASED', answeredBy }, { by });
      if (!w.ok) continue; // its flight data is gone: the reconcile closes the request
      ctx.releaseStore.answer(r.flightDataId, {
        state: 'RELEASED', revoked: false,
        answer: { departureRelease: 'RELEASED', releaseTimeUtc: null, voidTimeUtc: null, expectDelayMin: null, heading: null, altitude: null, by: answeredBy, at: ctx.clock.now(), standing: true },
      });
      standing.push(r.flightDataId);
    }
  }
  return { ok: true, changed, subject, standing: standing.length ? standing : undefined, flightDataChanged: standing };
};
