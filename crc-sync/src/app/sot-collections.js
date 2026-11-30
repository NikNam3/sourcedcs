'use strict';

// The SOT collections crc-sync reads (docs/wip/DES-SSOT-P04.md §5.3), each through a collection follower
// (sim/collection-follower.js) and the reader built on it. The readers exist from createApp on, so the routes can hold
// them; the followers start with the SOT client (app/sim-wiring.js start()). Before that, and without a SOT, every
// reader answers as it does with no answer: unavailable.

const { followCollection } = require('../sim/collection-follower');
const { createFlightPlanSource } = require('../efsp/flight-plan-lookup');

/**
 * @returns {{flightPlans: {lookup: Function, list: Function}, start: (sot: object|null) => void, stop: () => void}}
 */
function createSotCollections() {
  let flightPlans = null;
  const flightPlanAnswer = { last: () => (flightPlans ? flightPlans.last() : null) };

  function start(sot) {
    stop();
    flightPlans = followCollection({ sot, domain: 'flight-plans', item: 'dd1801' });
  }

  function stop() {
    if (flightPlans) flightPlans.stop();
    flightPlans = null;
  }

  return { flightPlans: createFlightPlanSource(flightPlanAnswer), start, stop };
}

module.exports = { createSotCollections };
