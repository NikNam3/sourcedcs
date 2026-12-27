'use strict';

// What the pilot of an aircraft that is to take off wants next (docs/adr/0221), read from its strip: its clearance, then to taxi, then the runway.
// Only one that is moved on the ground on our word (`taxisAt`, traffic/taxiing.js): a pilot who cannot taxi asks for nothing.

/** @param {{ store, lookupsFor, directory }} d the flight runtime's */
function createOutbound({ store, lookupsFor, directory }) {
  return {
    /**
     * @returns {{ wants: 'CLEARANCE'|'TAXI'|'TAKEOFF'|null, pos: string|null, end: string|null, to: string|null, isOnRunway: string|null }|null} `pos` who
     *   answers that wish, null for whoever it talks to; `end` the runway end it stands short of, `to` where it flies to, `isOnRunway` the end it
     *   is lined up on. Null: it does not depart
     */
    of({ id, facts: { surface: { state, values }, clearance } }) {
      const lookups = lookupsFor(store.world());
      const track = lookups.aircraft(id);
      const field = track?.taxisAt ?? null;
      if (field === null || values.afterLanding || ['LANDED', 'AIRBORNE', 'CLEARED_TO_LAND'].includes(state)) return null;
      const said = { wants: null, pos: null, end: null, to: lookups.filedPlan(id)?.destination ?? null, isOnRunway: track.onRunway() };
      if (clearance.state === 'NONE') return { ...said, wants: 'CLEARANCE' };
      if (state === 'PARKED') return { ...said, wants: 'TAXI', pos: directory.movementAreaOwner(field) };
      return state === 'HOLDING_SHORT' ? { ...said, wants: 'TAKEOFF', pos: directory.runwayOwner(field), end: values.runwayEnd } : said;
    },
  };
}

module.exports = { createOutbound };
