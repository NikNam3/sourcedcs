'use strict';

// The standing release (docs/adr/0174, DES-RELEASE-2 §3.2): when a runway end's switch goes from ON_REQ to AUTO, every
// request of that end still open or held is answered RELEASED, `standing: true`. The answer stays if the switch goes back.
// Two callers: SetReleaseMode (the release Position that set the switch answers) and release-unstaffed.js (no release
// Position is left at the field, decision H189: nobody answered, `by` is null).

const { OPEN_REQUEST_STATES } = require('./release-gate');

/**
 * @param {object} ctx the facade's context
 * @param {{airportIcao:string, runwayEnd:string, answeredBy:{facilityId,positionId}|null, by:string|null}} args
 * @returns {string[]} the flightDataIds answered (their flight data was written)
 */
function releaseStanding(ctx, { airportIcao, runwayEnd, answeredBy, by }) {
  const standing = [];
  for (const r of ctx.releaseStore.getAll()) {
    if (r.airportIcao !== airportIcao || r.runwayEnd !== runwayEnd || !OPEN_REQUEST_STATES.includes(r.state)) continue;
    const w = ctx.flightDataStore.setDepartureRelease(r.flightDataId, { departureRelease: 'RELEASED', answeredBy }, { by });
    if (!w.ok) continue; // its flight data is gone: the reconcile closes the request
    ctx.releaseStore.answer(r.flightDataId, {
      state: 'RELEASED', revoked: false,
      answer: { departureRelease: 'RELEASED', releaseTimeUtc: null, voidTimeUtc: null, expectDelayMin: null, heading: null, altitude: null, by: answeredBy, at: ctx.clock.now(), standing: true },
    });
    standing.push(r.flightDataId);
  }
  return standing;
}

module.exports = { releaseStanding };
