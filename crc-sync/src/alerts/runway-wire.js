'use strict';

// The tower's runway safety inhibits on the wire (STATE-MODEL-PLAN-S4-ALERTS Task 13): `efsp-runway-inhibit`
// `{ what: 'TARGET'|'ARRIVALS', trackId?, on, actingPositionId, clientMutationId }`. The session must be Primary at the
// acting Position, and that Position an LC (ASDE-X is the tower's): a target in its picture is inhibited or no longer
// (the square, runway-kind.js inhibitTarget), or the Position's arrival alerts go off for arrivalsOffSec or back on.
// Answers the ack's result; the hub sends every session its alerts again on success.

const { ROLES } = require('../efsp/authority/roles.js');

const WHAT = ['TARGET', 'ARRIVALS'];

/**
 * @param {object} session the hub's session (coverage.signedOnPositions, lastSent)
 * @param {object} msg
 * @param {{ runway: object|null, roleOf: (positionId) => string|null }} deps
 * @returns {{ ok: true }|{ ok: false, reason: string, detail: string }}
 */
function runwayInhibit(session, msg, { runway, roleOf }) {
  const refuse = (reason, detail) => ({ ok: false, reason, detail });
  if (!WHAT.includes(msg.what) || typeof msg.on !== 'boolean' || typeof msg.actingPositionId !== 'string'
    || (msg.what === 'TARGET' && typeof msg.trackId !== 'string')) {
    return refuse('VALIDATION_ERROR', 'a runway inhibit names what (TARGET with a trackId, or ARRIVALS), on true or false and the acting Position');
  }
  if (!runway) return refuse('VALIDATION_ERROR', 'this server raises no runway alerts');
  const positions = (session && session.coverage && session.coverage.signedOnPositions) || [];
  const position = positions.find(p => p.positionId === msg.actingPositionId && p.isPrimary);
  if (!position) return refuse('NOT_HOLDING_POSITION', `you are not Primary at ${msg.actingPositionId}`);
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

module.exports = { runwayInhibit, towerState };
