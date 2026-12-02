'use strict';

// No release Position left at a field (decision H189 (3c), amending ADR 0174 and RELEASE2-PLAN-S decision 4): when none
// of a field's release Positions is staffed or consolidated at a staffed Position, every ON_REQ end of that field goes
// back to AUTO, the standing release, and its open and held requests are released standing (release-standing.js), as
// SetReleaseMode's ON_REQ -> AUTO does. Only a release Position can set the switch, so "held" would leave the tower stuck
// on a requirement whose author had left. A returning release controller sets ON_REQ again by hand.
//
// Not before `ctx.releaseRevertAfter` (decision H190): for the sign-on grace after start-up, a wall-clock time, since it
// waits for controllers to reconnect (real time), not for the scenario: the mission clock can be paused or stepped. Who
// is signed on is not persisted, so at start-up nobody is present until they are back. After the grace the 15 s sweep
// settles a field nobody came back to.
//
// Run first in every reconcile (release-auto-request.js), so the switch, the answers and the closes settle in one pass.
// One audit line per end switched: op `SystemReleaseModeAuto`, actor `system`, reason `NO_RELEASE_POSITION`.

const { releaseStanding } = require('./release-standing');

const REASON = 'NO_RELEASE_POSITION';

/** @returns {{ends: {airportIcao:string, runwayEnd:string}[], standing: string[]}} */
function autoWhereNobodyReleases(ctx) {
  const ends = [];
  const standing = [];
  const rp = ctx.releasePositions;
  if (ctx.wallClock && ctx.wallClock.now() < (ctx.releaseRevertAfter || 0)) return { ends, standing };
  for (const facilityId of ctx.facilityConfig.getFacilityIds()) {
    const airfield = rp.airfieldOf(facilityId);
    if (!airfield) continue;
    if (rp.releasePositionsOfAirfield(facilityId).some(p => rp.isPresent(p))) continue;
    for (const runwayEnd of airfield.runwayEnds) {
      const { airportIcao } = airfield;
      if (ctx.releaseStore.modeOf(airportIcao, runwayEnd) !== 'ON_REQ') continue;
      const mutation = { clientMutationId: null, op: { kind: 'SystemReleaseModeAuto', airportIcao, runwayEnd, mode: 'AUTO' } };
      ctx.releaseStore.guarded(mutation, { actingPositionId: null, by: 'system' }, () => {
        ctx.releaseStore.setMode(airportIcao, runwayEnd, 'AUTO');
        const answered = releaseStanding(ctx, { airportIcao, runwayEnd, answeredBy: null, by: 'system' });
        standing.push(...answered);
        return { ok: true, why: REASON, subject: { airportIcao, runwayEnd }, standing: answered.length ? answered : undefined };
      });
      ends.push({ airportIcao, runwayEnd });
    }
  }
  return { ends, standing };
}

module.exports = { autoWhereNobodyReleases };
