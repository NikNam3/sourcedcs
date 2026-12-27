'use strict';

// What the pilot of a departure asks for unasked (docs/adr/0221; AIM 4-2-3 a 1): its clearance, to taxi, and short of the runway that it is ready.
// Each once, to the Position that can give it, when the pilot talks to that one already; one that is sent there says it in its first call
// (own-calls.js). It gives up a call that finds no gap and makes it again, since nobody else will. After a restart it asks once more.

const { requestOf } = require('./phrases.js');

/** Its engines take about this long. */
const STARTS_S = Object.freeze([60, 90]);

/** @param {{ pilots, saying, hasReadback(flightId): boolean, settings: { readbackS: number[], checkInS: number[] } }} d */
function createDepartureCalls({ pilots, saying, hasReadback, settings }) {
  const calls = new Map(); // flight id -> Call with { wants, isSaid }
  let made = 0;
  const delayOf = (wants) => (wants === 'TAXI' ? STARTS_S : settings.checkInS);

  function look(flight) {
    const wish = pilots.outbound.of(flight);
    const pos = pilots.positionOf(flight.facts);
    if (!wish?.wants || !pilots.isHeard(pos) || (wish.pos !== null && wish.pos !== pos)) { calls.delete(flight.id); return; }
    const had = calls.get(flight.id);
    if (had?.wants === wish.wants && had.pos === pos) return;
    const isSaid = flight.facts.frequency.state === 'SENT';
    if (!isSaid && hasReadback(flight.id)) return;
    calls.set(flight.id, { id: `d${made += 1}`, flightId: flight.id, pos, wants: wish.wants, isSaid, dueAt: saying.later(delayOf(wish.wants)), seen: null });
  }

  return {
    /** The calls still to be made. */
    waiting() {
      const flights = pilots.all();
      const there = new Set(flights.map(f => f.id));
      for (const id of calls.keys()) if (!there.has(id)) calls.delete(id);
      flights.forEach(look);
      const open = [...calls.values()].filter(c => !c.isSaid);
      for (const call of open) if (saying.isTooLate(call)) call.dueAt = saying.later(settings.checkInS);
      return open.map(call => saying.asSaid(call, (c, flight) => requestOf(c.pos, saying.wordsOf(c, flight)))).filter(Boolean);
    },
    /** The call is on the air (`isSaid`), or could not be made. */
    over(id, { isSaid }) {
      for (const call of calls.values()) {
        if (call.id !== id) continue;
        if (isSaid) { call.isSaid = true; saying.onAir(call); } else call.dueAt = saying.later(settings.checkInS);
      }
    },
    clear: () => calls.clear(),
  };
}

module.exports = { createDepartureCalls };
