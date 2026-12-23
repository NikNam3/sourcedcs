'use strict';

// Sign-on on the wire (STATE-MODEL-PLAN-S2 Task 14; P3, P5): `efsp-set-positions` declares the whole set of Positions a
// controller is signed on to at one Facility (position-store.js setSignedOnPositions; guide §4.8), and a closed session
// whose grace ran out is signed off every Facility. Either way the staffing moved: the caller's `onStaffingChanged` runs
// (the flight store's H189 revert under the H190 grace, P5) and every Facility's Positions go out again (a sign-on at
// one can change who covers another's, docs/adr/0132 §5). There is no default Facility (docs/adr/0172): the message
// names its own, and every Position it signs on must be that Facility's. Sectors held together must hang together
// (position-ask.js connectionRefusal; `NOT_ADJACENT`). `ctx.asks` are the open asks for held Positions.

const { positionsFrame, positionsAck } = require('../efsp/frames');
const { no } = require('../wire/refusals');
const { connectionRefusal } = require('./position-ask');

/**
 * Every Position entry of a Facility as the wire carries it: the store's own (Primary, Observers, frequencies), its
 * Facility and its role (positionRoles). The one place Positions are serialised.
 */
function positionsOf(ctx, facilityId) {
  return ctx.positionStoreFor(facilityId).getAll().map(p => ({ ...p, facilityId, role: ctx.directory.roleOf(p.positionId) }));
}

/** Every Facility's Positions, in the Facilities' order. */
function allPositions(ctx) {
  return ctx.directory.facilityIds().flatMap(f => positionsOf(ctx, f));
}

/** What a controller is signed on to, one ack per Facility: sent when Positions were given to or by them. */
function signedOnFrames(ctx, controllerId) {
  return ctx.directory.facilityIds().map((f) => {
    const store = ctx.positionStoreFor(f);
    return positionsAck(f, { signedOn: store.signedOnBy(controllerId), monitoring: store.frequenciesHeldBy(controllerId) });
  });
}

/** One efsp-positions frame per Facility. */
function positionsFrames(ctx) {
  return ctx.directory.facilityIds().map(f => positionsFrame(f, positionsOf(ctx, f)));
}

function setPositions(ctx, session, msg) {
  const facilityId = typeof msg.facilityId === 'string' ? msg.facilityId : null;
  const refuse = (code, detail) => ({ ack: positionsAck(facilityId, { refusal: no(code, detail) }), broadcasts: [] });
  if (!facilityId) return refuse('VALIDATION_ERROR', 'efsp-set-positions names its Facility');
  const positionStore = ctx.positionStoreFor(facilityId);
  if (!positionStore) return refuse('VALIDATION_ERROR', `unknown facilityId: ${facilityId}`);
  const asked = Array.isArray(msg.signedOn) ? msg.signedOn : [];
  // A Position of another Facility refuses the whole message; one of no Facility (a range since deleted) is dropped by
  // the Position store, as it always was.
  const foreign = asked.filter(id => { const home = ctx.directory.facilityOf(id); return home && home !== facilityId; });
  if (foreign.length) {
    return refuse('FACILITY_MISMATCH', foreign.map(id => `${id} is a Position of ${ctx.directory.facilityOf(id)}, not ${facilityId}`).join('; '));
  }
  const apart = connectionRefusal(ctx.directory, facilityId, asked);
  if (apart) return { ack: positionsAck(facilityId, { refusal: apart, signedOn: positionStore.signedOnBy(session.controllerId) }), broadcasts: [] };
  if (!asked.length) ctx.asks.leave(session.controllerId, facilityId);
  const { signedOn } = positionStore.setSignedOnPositions(session.controllerId, session.who, asked);
  positionStore.drainTakenOver(); // a takeover is a sign-off of that Position: the staffing change below covers it
  ctx.onStaffingChanged();
  return {
    ack: positionsAck(facilityId, { signedOn, monitoring: positionStore.frequenciesHeldBy(session.controllerId) }),
    broadcasts: positionsFrames(ctx),
  };
}

/** A controller's connection is gone and its grace ran out: signed off every Position at every Facility (§4.8.6). */
function signOff(ctx, controllerId) {
  ctx.asks.leave(controllerId);
  let vacated = 0;
  for (const facilityId of ctx.directory.facilityIds()) {
    const store = ctx.positionStoreFor(facilityId);
    if (store) vacated += store.onDisconnect(controllerId).vacated.length;
  }
  if (!vacated) return { broadcasts: [] };
  ctx.onStaffingChanged();
  return { broadcasts: positionsFrames(ctx) };
}

module.exports = { positionsOf, allPositions, positionsFrames, signedOnFrames, setPositions, signOff };
