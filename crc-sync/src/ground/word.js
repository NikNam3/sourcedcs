'use strict';

// What a simulated aircraft on the ground may do, read from its strip and from who works the field (docs/adr/0221). Pure.
//   - its taxi clearance binds it where a human works the movement area, the runway's words where one works the runway (3-1-3). With nobody
//     there it taxis by itself, crosses and enters a runway that is free, and takes off (AIM 4-1-9)
//   - its way: to the runway end it was told last to hold short of, else the one in use for departures; one that landed goes to its parking place
//   - without its clearance, or not released, it goes no farther than the runway (4-3-4)

const ON_THE_WAY = Object.freeze(['TAXIING', 'HOLDING_SHORT']);
const CLEARED = Object.freeze(['CLEARED', 'RELEASED']);

/** The runway end it is to depart from, or null. */
function endOf({ state, values }, departureEnd) {
  if (state === 'LUAW' || state === 'CLEARED_FOR_TAKEOFF') return values.runwayEnd;
  return values.holdShort.at(-1) ?? departureEnd;
}

/**
 * @param {object|null} facts its strip's; null: it ended, which only one that has landed outlives
 * @param {{ isIn: boolean, groundHuman: boolean, towerHuman: boolean, isFree: (end: string) => boolean, departureEnd: string|null }} q `isIn`:
 *   it has landed; `isFree`: nothing on that runway and nobody about to land on it
 * @returns {{ isToTaxi: boolean, isHeld: boolean, mayCross: (ends: string[]) => boolean, mayEnter: boolean, mayTakeOff: boolean, end: string|null,
 *   via: string[]|null }} `end` null: to its parking place, or no runway is known
 */
function wordFor(facts, { isIn, groundHuman, towerHuman, isFree, departureEnd }) {
  const surface = facts?.surface ?? { state: 'PARKED', values: { holdShort: [] } };
  const { state, values } = surface;
  const isOnTheWay = ON_THE_WAY.includes(state);
  const crossing = values.crossing ?? [];
  const word = {
    isHeld: values.held === true,
    via: isOnTheWay && values.taxiRoute?.length ? values.taxiRoute : null,
    mayCross: towerHuman || groundHuman ? (ends) => ends.some(e => crossing.includes(e)) : (ends) => isFree(ends[0]),
    mayEnter: false, mayTakeOff: false, end: null,
  };
  if (isIn) return { ...word, isToTaxi: facts === null || !groundHuman || isOnTheWay };
  const end = endOf(surface, departureEnd);
  const isCleared = facts !== null && CLEARED.includes(facts.clearance.state);
  const mayTakeOff = state === 'CLEARED_FOR_TAKEOFF' || (!towerHuman && isCleared && end !== null && isFree(end));
  return { ...word, end, isToTaxi: groundHuman ? state !== 'PARKED' : isCleared || isOnTheWay, mayTakeOff, mayEnter: mayTakeOff || state === 'LUAW' };
}

module.exports = { wordFor };
