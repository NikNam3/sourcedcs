'use strict';

// The pilot turns an approach clearance down (docs/adr/0218; P/CG UNABLE): its runway end is one DCS does not land on now. The strip did
// not take the clearance, so there is no readback; the pilot says so to the Position that gave it, and asks for the approach it can fly.
// The next instruction to the flight answers it: then it is not said any more.

const { unableRunwayOf } = require('./phrases.js');
const { factsByFlight } = require('./saying.js');

/** @param {{ pilots, saying, settings: { readbackS: number[] } }} d pilots.js, saying.js, settings.js */
function createUnableCalls({ pilots, saying, settings }) {
  const calls = new Map(); // flight id -> Call with { runwayEnd }
  let made = 0;

  const isWith = (flight, pos) => pilots.isHeard(pos) && pilots.positionOf(flight.facts) === pos;

  return {
    /** The clearance to `runwayEnd`, typed by one of `hats`, was turned down. Said only where the pilot heard it. */
    unable(flightId, hats, runwayEnd) {
      const flight = pilots.get(flightId);
      const pos = flight && pilots.positionOf(flight.facts);
      if (!flight || !hats.includes(pos) || !isWith(flight, pos)) return;
      calls.set(flightId, { id: `n${made += 1}`, flightId, pos, runwayEnd, dueAt: saying.later(settings.readbackS), seen: null });
    },
    /** An item of the flight store. */
    note({ source, changes }) {
      if (source === 'controller') for (const [id] of factsByFlight(changes)) calls.delete(id);
    },
    /** The calls still to be made. */
    waiting() {
      const said = [];
      for (const [id, call] of calls) {
        const now = saying.asSaid(call, (c, flight) => (isWith(flight, c.pos) ? unableRunwayOf(c.runwayEnd, saying.wordsOf(c, flight)) : null));
        if (now && !saying.isTooLate(call)) said.push(now); else calls.delete(id);
      }
      return said;
    },
    over(id, { isSaid }) {
      for (const [flightId, call] of calls) {
        if (call.id !== id) continue;
        if (isSaid) saying.onAir(call);
        calls.delete(flightId);
      }
    },
    clear: () => calls.clear(),
  };
}

module.exports = { createUnableCalls };
