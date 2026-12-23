'use strict';

// Where a flight goes next, for the flight wire (docs/adr/0201): the fix it meets next on what it was cleared (without a cleared route,
// on what it filed), and for the controller who has it the Position whose airspace comes after their own. The way is the automatic
// Center's (automation/way-ahead.js); the strip's offers look along the course instead (flight/receivers.js). Worked out once per
// flight every KEEP_S of the mission clock, and at every change of the flight: the wire asks it for every session.

const { wayOf, fixesLeft } = require('../automation/way-ahead.js');
const { fixAt } = require('./track-geometry.js');

const KEEP_S = 5;

/** The filed route's words, its airports left out; [] without a plan. */
function filedFixes(filed) {
  const ends = [filed?.departure, filed?.destination];
  return (filed?.route ?? '').split(/\s+/).filter(w => w && !ends.includes(w));
}

/**
 * @param {{ pointIndex: () => object|null, lookupsFor: ((world) => object) & { areas }, filedOf: (flightId) => object|null,
 *   clock: { now() } }} deps
 * @returns {{ aheadOf(world: object, flightId: string): { fix: string|null, position: string|null }|null }} null with no track;
 *   `position` null when nobody holds it, nobody is ahead, or more than one is (never a first match)
 */
function createAheadView({ pointIndex, lookupsFor, filedOf, clock }) {
  const kept = new WeakMap(); // the flight as it is now -> { at, ahead }
  const pointOf = (name) => fixAt(pointIndex(), name);

  function work(world, flight) {
    const lookups = lookupsFor(world);
    const track = lookups.track(flight.id);
    if (!track) return null;
    const { facts } = flight;
    const filed = facts.lateral.values.route?.length || facts.lateral.values.fix ? [] : filedFixes(filedOf(flight.id));
    const { holder } = facts.control.values;
    if (holder === null || !track.airborne) return { fix: fixesLeft(facts, track, pointOf, filed)[0] ?? null, position: null };
    const way = wayOf({ facts, track, pointOf, areas: lookupsFor.areas, isOwn: lookups.ownAreas(holder), filed });
    return { fix: way.rest[0] ?? null, position: way.next };
  }

  return {
    aheadOf(world, flightId) {
      const flight = world.flights[flightId];
      const at = Math.floor(clock.now() / 1000 / KEEP_S);
      const known = kept.get(flight);
      if (known?.at === at) return known.ahead;
      const ahead = work(world, flight);
      kept.set(flight, { at, ahead });
      return ahead;
    },
  };
}

module.exports = { createAheadView };
