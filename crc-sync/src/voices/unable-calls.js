'use strict';

// The pilot turns an instruction down (docs/adr/0218; P/CG UNABLE): a runway end DCS does not land on now, a taxi route no line leads over, a
// parking place it cannot have, or a word no simulated pilot can do. The strip did not take it, so there is no readback; the pilot says so to
// the Position that gave it, and asks for the approach it can fly where it was one.
// The next instruction to the flight answers it: then it is not said any more.

const { unableOf } = require('./phrases.js');
const { factsByFlight } = require('./saying.js');

const SPOKEN = Object.freeze(['UNABLE_RUNWAY', 'UNABLE_TAXI', 'UNABLE_STAND', 'PILOT_UNABLE']);

/** @param {{ pilots, saying, settings: { readbackS: number[] } }} d pilots.js, saying.js, settings.js */
function createUnableCalls({ pilots, saying, settings }) {
  const calls = new Map(); // flight id -> Call with { refusal }
  let made = 0;

  const isWith = (flight, pos) => pilots.isHeard(pos) && pilots.positionOf(flight.facts) === pos;

  return {
    /** What one of `hats` typed was refused with `refusal`: said only where it is the pilot's and the pilot heard it. */
    unable(flightId, hats, refusal) {
      if (!SPOKEN.includes(refusal.refusal)) return;
      const flight = pilots.get(flightId);
      const pos = flight && pilots.positionOf(flight.facts);
      if (!flight || (refusal.refusal === 'PILOT_UNABLE' && refusal.detail !== flight.callsign) || !hats.includes(pos) || !isWith(flight, pos)) return;
      calls.set(flightId, { id: `n${made += 1}`, flightId, pos, refusal, dueAt: saying.later(settings.readbackS), seen: null });
    },
    /** An item of the flight store. */
    note({ source, changes }) {
      if (source === 'controller') for (const [id] of factsByFlight(changes)) calls.delete(id);
    },
    /** The calls still to be made. */
    waiting() {
      const said = [];
      for (const [id, call] of calls) {
        const now = saying.asSaid(call, (c, flight) => (isWith(flight, c.pos) ? unableOf(c.refusal, saying.wordsOf(c, flight)) : null));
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
