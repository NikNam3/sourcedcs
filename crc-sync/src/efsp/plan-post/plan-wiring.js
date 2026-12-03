'use strict';

// Builds the EFSP's plan poster (DES-V26 §3) from the facade's context (efsp/index.js): routing, Bays and purge times
// from the facility config, read per call so a replaced facility config applies at once; board-deltas through
// wire/frames.js like every other server-originated Board write.

const { createPlanPoster } = require('./plan-poster');
const { createPlanRouting } = require('./plan-routing');
const { planTimesOf } = require('../facility-schema-plans');
const { boardDelta, touchedStrips } = require('../wire/frames');
const log = require('../../log').logger('efsp:plan-post');

/**
 * @param {object} ctx the facade's context: boardStoreFor, flightDataStore, facilityConfig, clock, wallClock
 * @param {() => string[]} facilityIds every Facility with a Board
 */
function createEfspPlanPoster(ctx, facilityIds) {
  const { facilityConfig } = ctx;
  return createPlanPoster({
    boardStoreFor: ctx.boardStoreFor, facilityIds, flightDataStore: ctx.flightDataStore, clock: ctx.clock, wallClock: ctx.wallClock,
    routing: createPlanRouting({
      getFacilityIds: () => facilityConfig.getFacilityIds(), getFacilityConfig: (id) => facilityConfig.getFacilityConfig(id),
      positionsWithRole: (f, role) => facilityConfig.positionsWithRole(f, role), hasRole: (f, role) => facilityConfig.hasRole(f, role),
    }),
    bays: { getBaysFor: (positionId, facilityId) => facilityConfig.getBaysFor(positionId, facilityId) },
    purgeMinOf: (facilityId) => planTimesOf(facilityConfig.getFacilityConfig(facilityId) || {}).purgeMin,
    deltaFor: (facilityId, flightDataList) => {
      const boardStore = ctx.boardStoreFor(facilityId);
      return boardDelta(ctx, boardStore, facilityId, touchedStrips(ctx, boardStore, facilityId, boardStore.drainTouched(), null), flightDataList);
    },
    log,
  });
}

module.exports = { createEfspPlanPoster };
