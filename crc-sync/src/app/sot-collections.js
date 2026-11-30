'use strict';

// The SOT collections crc-sync reads (docs/wip/DES-SSOT-P04.md §5.3), each through a collection follower
// (sim/collection-follower.js): the DD1801 flight plans, through the reader built on them, and the airspace bookings, whose
// last answer the calendar reads (efsp/airspace-calendar.js). The readers exist from createApp on, so the routes can hold
// them; the followers start with the SOT client (app/sim-wiring.js start()). Before that, and without a SOT, every
// reader answers as it does with no answer: unavailable.

const { followCollection } = require('../sim/collection-follower');
const { createFlightPlanSource } = require('../efsp/flight-plan-lookup');

/**
 * @param {{onBookings?: () => void}} [d] `onBookings` runs after every bookings.airspace answer
 * @returns {{flightPlans: {lookup: Function, list: Function}, bookings: () => object|null, start: (sot: object|null) => void, stop: () => void}}
 *   `bookings()` is the last bookings.airspace answer (a sot-client Known), or null
 */
function createSotCollections({ onBookings = () => {} } = {}) {
  let flightPlans = null;
  let bookings = null;
  const flightPlanAnswer = { last: () => (flightPlans ? flightPlans.last() : null) };

  function start(sot) {
    stop();
    flightPlans = followCollection({ sot, domain: 'flight-plans', item: 'dd1801' });
    bookings = followCollection({ sot, domain: 'bookings', item: 'airspace', onAnswer: () => onBookings() });
  }

  function stop() {
    if (flightPlans) flightPlans.stop();
    if (bookings) bookings.stop();
    flightPlans = null;
    bookings = null;
  }

  return {
    flightPlans: createFlightPlanSource(flightPlanAnswer),
    bookings: () => (bookings ? bookings.last() : null),
    start,
    stop,
  };
}

module.exports = { createSotCollections };
