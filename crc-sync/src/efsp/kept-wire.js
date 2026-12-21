'use strict';

// The kept EFSP wire (STATE-MODEL-PLAN-S2 Task 14, P3): sign-on (positions-wire.js), the snapshot a session gets at
// connect, and the frequency frames. The frequency change and OPS's filing are request/answer wires of their own
// (frequency-wire.js, plan-file-wire.js). Every flight message is the flight wire's (src/flight-runtime/wire/); nothing
// here knows a flight.
//
// handleMessage returns `{ ack, broadcasts }` for `efsp-set-positions`, or null for any other message: `ack` to the
// sender, `broadcasts` to every session.

const { VERSION, frequencyDelta } = require('./wire/kept-frames');
const { allPositions, setPositions, positionsFrames } = require('./positions-wire');
const { wireTopology } = require('./facility-topology');

function snapshotMessage(ctx, session = null) {
  const { facility } = ctx;
  const facilityIds = facility.getFacilityIds();
  return {
    version: VERSION, type: 'efsp-snapshot',
    facilities: facilityIds,
    // The client's Facility directory (facility-topology.js): Positions, roles, display order, consolidation.
    facilityTopology: wireTopology(facility, ctx.directory),
    positionLetters: facility.allPositionLetters(),
    airportSurfacePositions: facility.allAirportSurfacePositions(),
    positions: allPositions(ctx),
    frequencies: ctx.serviceFrequencies.getAll(),
    stereoRoutes: ctx.stereoRoutes.active(),
    frequencyState: ctx.serviceFrequencies.state(),
    frequencyOwnersByFacility: Object.fromEntries(facilityIds.map(f => [f, [...(facility.getFacilityConfig(f).frequencyOwners || [])]])),
    ...(session ? { self: { controllerId: session.controllerId || null } } : {}),
  };
}

function handleMessage(ctx, session, msg) {
  return msg.type === 'efsp-set-positions' ? setPositions(ctx, session, msg) : null;
}

/** The frequencies as one efsp-frequency-delta per Facility and one for OTHER (facilityId null). */
function frequencyFrames(ctx) {
  return [...ctx.facility.getFacilityIds(), null].map(f => frequencyDelta(ctx.serviceFrequencies, f));
}

/** What a frequencies answer sends (docs/adr/0171): each changed Facility's delta, then every Facility's Positions. */
function frequencyChangeFrames(ctx, facilityIds) {
  const deltas = facilityIds.map(f => frequencyDelta(ctx.serviceFrequencies, f));
  return facilityIds.some(f => f !== null) ? [...deltas, ...positionsFrames(ctx)] : deltas;
}

module.exports = { handleMessage, snapshotMessage, frequencyFrames, frequencyChangeFrames };
