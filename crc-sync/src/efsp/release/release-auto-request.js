'use strict';

// The request goes by itself, and goes away by itself (docs/adr/0174, DES-RELEASE-2 §3.4, §3.7): run after every EFSP
// delivery (the hub's onEfspChange) and on the 15 s sweep, so the tower never asks by hand in the common case and a hat
// move settles an open card in the same round trip.
//
// For every ground departure of a field:
//   - queued or lined up at LC, on an ON_REQ runway, with no release (release-gate.js says RELEASE_REQUIRED), no request
//     yet, and a release Position present -> a request opens, `auto: true`, asked by the LC holding the Strip. With no
//     release Position present none opens (RELEASE2-PLAN-S decision 4: every open request has someone to answer it);
//   - a request whose flight one controller now holds end to end (§3.3 rule 1) -> it closes: released, no click;
//   - an unanswered request no release Position is present to answer -> it closes, and opens again when one signs on.
// Before all of it, a field with no release Position left goes back to AUTO (release-unstaffed.js, decision H189), so its
// open and held requests are released standing rather than closed.
// A request whose flight left the ground (DEPARTED or later), was dropped, or whose flight data is gone closes too (the
// line "Released, not yet airborne" goes when the flight is airborne).

const { ROLES } = require('../authority/roles');
const { ON_THE_GROUND } = require('./release-for');
const { requestFor, releaseNow, groundDepartureOf } = require('./apply');
const { autoWhereNobodyReleases } = require('./release-unstaffed');

const ASKING_STATES = new Set(['RUNWAY_QUEUE', 'LUAW']);

function _opensFor(ctx, found) {
  const { strip } = found;
  if (!ASKING_STATES.has(strip.state) || ctx.facilityConfig.roleOf(strip.ownerPositionId) !== ROLES.LC) return false;
  if (ctx.releaseStore.get(strip.flightDataId)) return false;
  const stamp = releaseNow(ctx, found);
  return !!stamp && stamp.state === 'RELEASE_REQUIRED';
}

/**
 * One pass. @returns {{changed:boolean, opened:string[], closed:string[], standing:string[], ends:object[]}} flightDataIds,
 * and the runway ends switched back to AUTO (`{airportIcao, runwayEnd}`)
 */
function reconcileReleases(ctx) {
  const store = ctx.releaseStore;
  const opened = [];
  const closed = [];
  if (!store || !ctx.releasePositions) return { changed: false, opened, closed, standing: [], ends: [] };
  const { ends, standing } = autoWhereNobodyReleases(ctx);

  for (const request of store.getAll()) {
    const found = groundDepartureOf(ctx, request.flightDataId);
    if (!found || !ctx.flightDataStore.getFlightData(request.flightDataId)) { if (store.close(request.flightDataId)) closed.push(request.flightDataId); continue; }
    const nobodyToAnswer = request.state === 'OPEN'
      && !ctx.releasePositions.releasePositionsOfStrip(found.facilityId, found.strip).some(p => ctx.releasePositions.isPresent(p));
    if (ctx.releasePositions.selfHeld(found.facilityId, found.strip) || nobodyToAnswer) {
      if (store.close(request.flightDataId)) closed.push(request.flightDataId);
    }
  }

  for (const facilityId of ctx.facilityConfig.getFacilityIds()) {
    if (!ctx.releasePositions.airfieldOf(facilityId)) continue;
    const board = ctx.boardStoreFor(facilityId);
    if (!board) continue;
    for (const strip of board.getAll()) {
      if (strip.stripType !== 'DEPARTURE' || !ON_THE_GROUND.has(strip.state)) continue;
      const found = { facilityId, strip };
      if (!_opensFor(ctx, found)) continue;
      const rec = requestFor(ctx, found, { requestedBy: { facilityId, positionId: strip.ownerPositionId }, auto: true });
      if (!rec.releasePositions.some(p => ctx.releasePositions.isPresent(p))) continue;
      store.open(rec);
      opened.push(strip.flightDataId);
    }
  }
  return { changed: opened.length > 0 || closed.length > 0 || ends.length > 0, opened, closed, standing, ends };
}

module.exports = { reconcileReleases };
