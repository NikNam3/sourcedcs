'use strict';

// What the release store puts on the wire (docs/adr/0174; docs/wip/RELEASE2-PLAN-S.md "The wire"): the snapshot's
// `releases`, the efsp-release-delta, and the read-scope filter of both. The airfields are derived when sent: their
// switches are the store's, their release and tower Positions the facility files'.

const { VERSION } = require('../wire/frames');

/** Every Facility whose tower works a field: `{ facilityId, airportIcao, runwayEnds, modes, releasePositions, towerPositions }`. */
function airfieldsWire(ctx) {
  const out = [];
  const rp = ctx.releasePositions;
  if (!rp || !ctx.releaseStore) return out;
  for (const facilityId of ctx.facilityConfig.getFacilityIds()) {
    const airfield = rp.airfieldOf(facilityId);
    if (!airfield) continue;
    out.push({
      facilityId, airportIcao: airfield.airportIcao, runwayEnds: airfield.runwayEnds,
      modes: ctx.releaseStore.modesOf(airfield.airportIcao, airfield.runwayEnds),
      releasePositions: rp.releasePositionsOfAirfield(facilityId), towerPositions: rp.towerPositionsOf(facilityId),
    });
  }
  return out;
}

/** The snapshot's `releases`. */
function releasesSnapshot(ctx) {
  if (!ctx.releaseStore) return { airfields: [], requests: [] };
  return { airfields: airfieldsWire(ctx), requests: ctx.releaseStore.getAll() };
}

/**
 * One efsp-release-delta for what moved since the last drain, or null when nothing did. `airfields` rides whole,
 * only when a switch moved.
 */
function releaseDelta(ctx, changes = ctx.releaseStore.drainChanges()) {
  if (!changes.updated.length && !changes.gone.length && !changes.airfields) return null;
  const store = ctx.releaseStore;
  return {
    version: VERSION, type: 'efsp-release-delta', releaseSeq: store.currentSeq, releaseEpoch: store.epoch,
    ...(changes.airfields ? { airfields: airfieldsWire(ctx) } : {}),
    requests: { updated: changes.updated, gone: changes.gone },
  };
}

/** A session that reads only what it owns (docs/adr/0080) hears of its visible flights' requests; the airfields go to everybody. */
function filterReleaseDelta(msg, flightDataIds) {
  const requests = msg.requests || {};
  return { ...msg, requests: { ...requests, updated: (requests.updated || []).filter(r => flightDataIds.has(r.flightDataId)) } };
}

function filterReleasesSlice(slice, flightDataIds) {
  return slice ? { ...slice, requests: (slice.requests || []).filter(r => flightDataIds.has(r.flightDataId)) } : slice;
}

module.exports = { airfieldsWire, releasesSnapshot, releaseDelta, filterReleaseDelta, filterReleasesSlice };
