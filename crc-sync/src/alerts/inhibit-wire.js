'use strict';

// The inhibits a controller sets on the wire (STATE-MODEL-PLAN-S4-ALERTS Tasks 13, 15): `efsp-alert-inhibit`
// `{ what: 'TARGET'|'ARRIVALS'|'LA', trackId?, on, actingPositionId, clientMutationId }`. The session must be Primary at
// the acting Position.
//   TARGET, ARRIVALS  the tower's (ASDE-X): the acting Position an LC; a target in its picture inhibited or no longer
//                     (the square, runway-kind.js inhibitTarget), or its arrival alerts off for arrivalsOffSec or back on
//   LA                STARS's per-track LA inhibit: the acting Position has track control of the track's flight
//                     (low-altitude-kind.js inhibitTrack)
// Answers the ack's result; the hub sends every session its alerts again on success.

const { ROLES } = require('../efsp/authority/roles.js');
const { refused } = require('../efsp/refusals');

const WHAT = ['TARGET', 'ARRIVALS', 'LA'];

/**
 * @param {object} session the hub's session (coverage.signedOnPositions, lastSent)
 * @param {object} msg
 * @param {{ runway: object|null, lowAltitude?: object|null, roleOf: (positionId) => string|null,
 *   controlsTrack?: (positionId, trackId) => boolean }} deps
 * @returns {{ ok: true }|{ ok: false, refusal: { refusal: string, detail: string } }}
 */
function alertInhibit(session, msg, { runway, lowAltitude = null, roleOf, controlsTrack = () => false }) {
  const refuse = refused;
  if (!WHAT.includes(msg.what) || typeof msg.on !== 'boolean' || typeof msg.actingPositionId !== 'string'
    || (msg.what !== 'ARRIVALS' && typeof msg.trackId !== 'string')) {
    return refuse('VALIDATION_ERROR', 'an inhibit names what (TARGET or LA with a trackId, or ARRIVALS), on true or false and the acting Position');
  }
  const positions = (session && session.coverage && session.coverage.signedOnPositions) || [];
  const position = positions.find(p => p.positionId === msg.actingPositionId && p.isPrimary);
  if (!position) return refuse('NOT_HOLDING_POSITION', `you are not Primary at ${msg.actingPositionId}`);
  if (msg.what === 'LA') {
    if (!lowAltitude) return refuse('VALIDATION_ERROR', 'this server raises no low-altitude alerts');
    if (!controlsTrack(position.positionId, msg.trackId)) return refuse('PERMISSION_DENIED', `${position.positionId} has no track control of that track`);
    lowAltitude.inhibitTrack(msg.trackId, msg.on);
    return { ok: true };
  }
  if (!runway) return refuse('VALIDATION_ERROR', 'this server raises no runway alerts');
  if (roleOf(position.positionId) !== ROLES.LC) return refuse('PERMISSION_DENIED', `${position.positionId} is not a tower's local control: the runway safety logic is not shown there`);
  if (msg.what === 'ARRIVALS') { runway.arrivalsOff(position.positionId, msg.on); return { ok: true }; }
  const seen = (session && session.lastSent) || new Map();
  if (msg.on && !seen.has(msg.trackId)) return refuse('NOT_FOUND', 'that target is not in your picture');
  runway.inhibitTarget(msg.trackId, msg.on);
  return { ok: true };
}

/**
 * The tower's state for a session holding `positions`: its LC Positions (`towerAt`, where it may send the inhibits), the
 * inhibited targets and where its arrival alerts are off. Nothing for a session with no LC.
 */
function towerState(runway, roleOf, positions) {
  const lc = (positions || []).filter(p => roleOf(p.positionId) === ROLES.LC).map(p => p.positionId);
  if (!runway || !lc.length) return {};
  return { towerAt: lc, runwayInhibited: runway.inhibitedTargets(), arrivalsOff: lc.filter(p => runway.arrivalsOffAt(p)) };
}

module.exports = { alertInhibit, towerState };
