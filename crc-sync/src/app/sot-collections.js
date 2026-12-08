'use strict';

// The SOT collections crc-sync reads (docs/wip/DES-SSOT-P04.md §5.3), each through a collection follower
// (sim/collection-follower.js): the DD1801 flight plans, through the reader built on them and into the flight runtime's plan
// link on every answer (`planLink.onPlans`, app.js; ADR 0175, STATE-MODEL-PLAN-S2 Task 11), and the airspace bookings, whose
// last answer the calendar reads (efsp/airspace-calendar.js). The station frequencies (docs/adr/0171) are the EFSP's own
// follower, started and stopped here with the same client. The readers exist from createApp on, so the routes can hold
// them; the followers start with the SOT client (app/sim-wiring.js start()). Before that, and without a SOT, every
// reader answers as it does with no answer: unavailable.
// The shared reference data (docs/wip/DES-SSOT-P05.md §5.4) is read, not followed: src/reference-reader.js reads `theaters`
// and `airfields` at start, at every mission load and, while either is not a fresh OK, on an OK sim.time answer
// (app/sim-wiring.js). `references` exists from createApp on too.

const { followCollection } = require('../sim/collection-follower');
const { createFlightPlanSource } = require('../efsp/flight-plan-lookup');
const { createReferenceReader } = require('../reference-reader');

// What an answer says, without its asOf: the same answer read again at a mission load is no news.
const said = (known) => JSON.stringify(known ? [known.state, known.value, known.reason] : null);

/**
 * @param {object} [d]
 * @param {(known: object) => void} [d.onFlightPlans] runs after every flight-plans.dd1801 answer (the plan link's onPlans)
 * @param {() => void} [d.onBookings] runs after every bookings.airspace answer
 * @param {() => void} [d.onReference] runs after a theaters or airfields answer that says something new
 * @param {object} [d.references] a reader of src/reference-reader.js's shape to use instead of one built on start (the soak's)
 * @param {() => Array<{start: (sot: object|null) => void, stop: () => void}>} [d.followers] other followers started and
 *   stopped with these, with the same client: the EFSP's frequencies (efsp/service-frequencies.js). Read at start().
 * @returns {{flightPlans: {lookup: Function, list: Function}, flightPlanAnswer: () => object|null, bookings: () => object|null,
 *   references: {theaters: () => object|null, airfields: () => object|null, refresh: () => Promise<void>},
 *   start: (sot: object|null) => void, stop: () => void}}
 *   `flightPlanAnswer()` and `bookings()` are the last flight-plans.dd1801 and bookings.airspace answers (a sot-client Known), or null
 */
function createSotCollections({ onFlightPlans = () => {}, onBookings = () => {}, onReference = () => {}, references: injected = null, followers = () => [] } = {}) {
  let flightPlans = null;
  let bookings = null;
  let reader = injected;
  const flightPlanAnswer = { last: () => (flightPlans ? flightPlans.last() : null) };
  const lastSaid = {};
  const onAnswer = (kind, known) => {
    const now = said(known);
    if (now === lastSaid[kind]) return;
    lastSaid[kind] = now;
    onReference();
  };
  const references = {
    theaters: () => (reader ? reader.theaters() : null),
    airfields: () => (reader ? reader.airfields() : null),
    refresh: () => (reader ? reader.refresh() : Promise.resolve()),
  };

  function start(sot) {
    stop();
    if (!injected) reader = createReferenceReader({ sot, onAnswer });
    references.refresh();
    flightPlans = followCollection({ sot, domain: 'flight-plans', item: 'dd1801', onAnswer: (known) => onFlightPlans(known) });
    bookings = followCollection({ sot, domain: 'bookings', item: 'airspace', onAnswer: () => onBookings() });
    for (const follower of followers()) follower.start(sot);
  }

  function stop() {
    if (flightPlans) flightPlans.stop();
    if (bookings) bookings.stop();
    for (const follower of followers()) follower.stop();
    flightPlans = null;
    bookings = null;
  }

  return {
    flightPlans: createFlightPlanSource(flightPlanAnswer),
    flightPlanAnswer: flightPlanAnswer.last,
    bookings: () => (bookings ? bookings.last() : null),
    references,
    start,
    stop,
  };
}

module.exports = { createSotCollections };
