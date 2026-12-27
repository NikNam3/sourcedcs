'use strict';

// Which aircraft came back to a ship or went elsewhere, for her status board (docs/adr/0226): their records end then and leave the world, the
// board keeps their lines while the event lasts. In memory only: after a restart the board begins with those that are out.
//   of(ship) -> [{ id, side, type, callsign, event, offAt, reason, at }], ABOARD or DIVERTED, the first one first; `at` mission time
//   reset()     another mission

const KEPT_MS = 90 * 60_000;
const SHOWN = Object.freeze(['ABOARD', 'DIVERTED']);

/** @param {{ store: { world(), onChange(fn) }, clock: { now() } }} d */
function createCameBack({ store, clock }) {
  const lines = new Map(); // ship aircraft id -> its line, with `ship`

  function note({ cause }) {
    const aircraft = cause ? store.world().shipAircraft?.[cause.subjectId] : null;
    if (!aircraft) return;
    if (aircraft.life.state !== 'ENDED') { lines.delete(aircraft.id); return; } // the end was taken back
    if (cause.kind !== 'end' || !SHOWN.includes(aircraft.life.reason)) return;
    const { id, ship, side, type, flightId, facts } = aircraft;
    const { event, offAt } = facts.launch.values;
    lines.set(id, { ship, line: { id, side, type, callsign: store.world().flights[flightId]?.callsign ?? null, event, offAt, reason: aircraft.life.reason, at: clock.now() } });
  }

  store.onChange(({ items }) => items.forEach(note));
  return {
    of(ship) {
      const since = clock.now() - KEPT_MS;
      for (const [id, { line }] of lines) if (line.at < since) lines.delete(id);
      return [...lines.values()].filter(l => l.ship === ship).map(l => l.line);
    },
    reset: () => lines.clear(),
  };
}

module.exports = { createCameBack };
