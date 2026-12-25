'use strict';

// "Say again" (docs/adr/0196; P/CG SAY AGAIN: "Used to request a repeat of the last transmission"): the pilot's last call on the
// frequency it is on, word for word as it was said, to the Position it was said to. It is no instruction: nothing on the strip changes.

/** @param {{ pilots, saying, settings: { readbackS: number[] } }} d pilots.js, saying.js, settings.js */
function createRepeats({ pilots, saying, settings }) {
  const last = new Map();  // flight id -> { pos, text }, what it said last
  const asked = new Map(); // flight id -> Call with { text }
  let made = 0;

  /** The last call, when one of `hats` heard it and has the pilot on the frequency still; else null. */
  function lastTo(flightId, hats) {
    const [flight, said] = [pilots.get(flightId), last.get(flightId)];
    return flight && said && hats.includes(said.pos) && pilots.positionOf(flight.facts) === said.pos ? said : null;
  }

  return {
    canRepeat: (flightId, hats) => lastTo(flightId, hats) !== null,
    /** @returns {boolean} whether the pilot will say it again */
    repeat(flightId, hats) {
      const said = lastTo(flightId, hats);
      if (said) asked.set(flightId, { id: `s${made += 1}`, flightId, ...said, dueAt: saying.later(settings.readbackS) });
      return said !== null;
    },
    /** The calls still to be made. */
    waiting() {
      for (const id of last.keys()) if (!pilots.get(id)) last.delete(id);
      const said = [];
      for (const [id, call] of asked) {
        const now = saying.asSaid(call, (c, flight) => (pilots.isHeard(c.pos) && pilots.positionOf(flight.facts) === c.pos ? c.text : null));
        if (now && !saying.isTooLate(call)) said.push(now); else asked.delete(id);
      }
      return said;
    },
    /** A call is on the air (`isSaid`), whoever's it was, or could not be made. */
    over(id, { isSaid, call: { flight, pos, text } }) {
      if (isSaid) last.set(flight.id, { pos, text });
      if (asked.get(flight.id)?.id !== id) return;
      if (isSaid) saying.onAir({ pos });
      asked.delete(flight.id);
    },
    clear() { last.clear(); asked.clear(); },
  };
}

module.exports = { createRepeats };
