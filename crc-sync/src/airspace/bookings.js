'use strict';

// The airspace bookings (docs/wip/DES-AIRSPACE.md §3.1, §6.3): follows the SOT's bookings.airspace and keeps its last answer, the
// past ones included; one missing from it was cancelled. Times are read once, into real milliseconds; a limit stays as the SOT
// has it (null: its area's own, which areas.js fills in). Its id is a number there and text here, as a plan's is.

const { followCollection } = require('../sim/collection-follower');

const readBooking = ({ id, airspaceRef, startUtc, endUtc, floor, ceiling, callsigns }) => ({ id: String(id), theater: airspaceRef.theater,
  airspaceId: airspaceRef.airspaceId, startMs: Date.parse(startUtc), endMs: Date.parse(endUtc), floor: floor ?? null, ceiling: ceiling ?? null,
  callsigns: callsigns ?? [] });

/**
 * @param {{ onAnswer: (known: object) => void }} d
 * @returns {{ start(sot), stop(), known(): object|null, all(): object[], refresh(): Promise<void> }}
 */
function createBookings({ onAnswer }) {
  let follower = null;
  let bookings = [];

  function read(known) {
    bookings = known.state === 'OK' ? known.value.map(readBooking) : [];
    onAnswer(known);
  }

  return {
    start(sot) { follower = followCollection({ sot, domain: 'bookings', item: 'airspace', onAnswer: read }); },
    stop() { follower?.stop(); follower = null; },
    known: () => follower?.last() ?? null,
    all: () => bookings,
    refresh: () => follower?.refresh() ?? Promise.resolve(),
  };
}

module.exports = { createBookings };
