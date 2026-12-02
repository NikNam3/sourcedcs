'use strict';

// RequestRelease (docs/adr/0174, DES-RELEASE-2 §3.4): the tower asks departure for a flight's release, by hand. The
// request normally goes by itself (release-auto-request.js); REQ REL asks again after a void or a withdrawn release.
// Only the tower Position holding the flight's Strip asks, while it is queued or lined up and not released.

const { ROLES } = require('../../authority/roles');
const { isReleased } = require('../release-gate');

const ASKING_STATES = new Set(['RUNWAY_QUEUE', 'LUAW']);

module.exports = function requestRelease(ctx, { actingPositionId, op }, { groundDepartureOf, requestFor, releaseNow }) {
  const found = groundDepartureOf(ctx, op.flightDataId);
  const subject = { flightDataId: op.flightDataId || null };
  if (!found) return { ok: false, reason: 'NOT_FOUND', detail: 'no departure on the ground for that flight', subject };
  const { facilityId, strip } = found;
  if (strip.ownerPositionId !== actingPositionId || ctx.facilityConfig.roleOf(actingPositionId) !== ROLES.LC || !ASKING_STATES.has(strip.state)) {
    return { ok: false, reason: 'PERMISSION_DENIED', detail: 'only the tower Position holding the queued or lined-up Strip asks for its release', subject };
  }
  if (isReleased(releaseNow(ctx, found))) return { ok: false, reason: 'VALIDATION_ERROR', detail: 'the flight is released already', subject };
  const rec = requestFor(ctx, found, { requestedBy: { facilityId, positionId: actingPositionId }, auto: false });
  if (!rec.releasePositions.some(p => ctx.releasePositions.isPresent(p))) {
    return { ok: false, reason: 'NO_RECEIVING_POSITION', detail: 'no release Position present', subject };
  }
  const request = ctx.releaseStore.open(rec);
  return { ok: true, request, subject: { ...subject, airportIcao: request.airportIcao, runwayEnd: request.runwayEnd } };
};
