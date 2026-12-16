'use strict';

// The kept EFSP wire (STATE-MODEL-PLAN-S2 Task 14, P3): the frequency family through the skeleton
// (wire/skeleton.js), sign-on (positions-wire.js), the snapshot a session gets at connect, and the frequency frames. Every flight message is the flight wire's
// (src/flight-runtime/wire/); nothing here knows a flight.
//
// handleMessage returns `{ ack, broadcasts }` (or `{ ack: null, broadcasts, later }` for a family the SOT answers), or
// null for a message that is not a kept EFSP message: `ack` to the sender, `broadcasts` to every session.

const skeleton = require('./wire/skeleton');
const families = require('./wire/families');
const { VERSION, frequencyDelta } = require('./wire/kept-frames');
const { allPositions, setPositions, positionsFrames } = require('./positions-wire');
const { wireTopology } = require('./facility-topology');
const { audited } = require('./wire/refusal-audit');

function snapshotMessage(ctx, session = null) {
  const { facility } = ctx;
  const facilityIds = facility.getFacilityIds();
  const tail = {};
  for (const family of families.FAMILIES) if (family.snapshotKey) tail[family.snapshotKey] = family.snapshot(ctx);
  return {
    version: VERSION, type: 'efsp-snapshot',
    facilities: facilityIds,
    // The client's Facility directory (facility-topology.js): Positions, roles, display order, consolidation.
    facilityTopology: wireTopology(facility, ctx.directory),
    positionLetters: facility.allPositionLetters(),
    airportSurfacePositions: facility.allAirportSurfacePositions(),
    positions: allPositions(ctx),
    ...tail,
    frequencyState: ctx.serviceFrequencies.state(),
    frequencyOwnersByFacility: Object.fromEntries(facilityIds.map(f => [f, [...(facility.getFacilityConfig(f).frequencyOwners || [])]])),
    ...(session ? { self: { controllerId: session.controllerId || null } } : {}),
  };
}

function handleMessage(ctx, session, msg, persist) {
  const family = families.byType[msg.type];
  if (family) return audited(ctx, session, msg, skeleton.run(family, ctx, session, msg, persist));
  if (msg.type === 'efsp-set-positions') return setPositions(ctx, session, msg);
  return null;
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
