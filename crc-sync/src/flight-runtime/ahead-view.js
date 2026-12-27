'use strict';

// Where a flight goes next, for the flight wire (docs/adr/0201): the fix it meets next on what it was cleared (without a cleared route,
// on what it filed), and for the controller who has it the Position whose airspace comes after their own. The way is the automatic
// Center's (automation/way-ahead.js); the strip's offers look along the course instead (flight/receivers.js). Worked out once per
// flight every KEEP_S of the mission clock, and at every change of the flight: the wire asks it for every session.
// `way` is the same as places, for the line on the map: the fixes ahead and the airport it goes to; cleared for an approach the fixes of the final
// still ahead and the runway end, without a published one the runway end alone.

const { wayOf, fixesLeft } = require('../automation/way-ahead.js');
const { fixAt } = require('./track-geometry.js');
const { onLine } = require('../flight/approach-procedure.js');

const KEEP_S = 5;

/** The filed route's words, its airports left out; [] without a plan. */
function filedFixes(filed) {
  const ends = [filed?.departure, filed?.destination];
  return (filed?.route ?? '').split(/\s+/).filter(w => w && !ends.includes(w));
}

/**
 * @param {{ pointIndex: () => object|null, lookupsFor: ((world) => object) & { areas }, filedOf: (flightId) => object|null,
 *   endGeometry: (runwayEnd) => { threshold: { lat, lon } }|null,
 *   clock: { now() } }} deps
 * @returns {{ aheadOf(world: object, flightId: string): { fix: string|null, position: string|null, way: { name, lat, lon }[] }|null }} null with no track;
 *   `position` null when nobody holds it, nobody is ahead, or more than one is (never a first match)
 */
function createAheadView({ pointIndex, lookupsFor, filedOf, endGeometry, clock }) {
  const kept = new WeakMap(); // the flight as it is now -> { at, ahead }
  const pointOf = (name) => fixAt(pointIndex(), name);

  const placed = (name) => { const p = pointOf(name); return p && { name, lat: p.lat, lon: p.lon }; };

  /** To the runway end of its approach clearance: one that is not on the final yet flies to its first fix. */
  function wayDown({ type, runwayEnd }, track, lookups) {
    const threshold = endGeometry(runwayEnd)?.threshold;
    if (!threshold) return [];
    const procedure = lookups.procedure(type, runwayEnd);
    const alongNm = procedure && onLine(track, procedure.threshold, procedure.courseTrue).alongNm;
    const fixes = (procedure?.final ?? []).filter(f => f.nm > 0 && f.nm < alongNm);
    return [...fixes.map(({ fix, lat, lon }) => ({ name: fix, lat, lon })), { name: runwayEnd.split('/')[1], lat: threshold.lat, lon: threshold.lon }];
  }

  function wayTo(flight, names, track, lookups) {
    const { lateral, clearance } = flight.facts;
    if (lateral.state === 'APPROACH_CLEARED') return wayDown(lateral.values.approach, track, lookups);
    const to = clearance?.values.destination ?? filedOf(flight.id)?.destination ?? null;
    const field = to === null ? null : pointIndex()?.airports?.get(to);
    return [...names.map(placed), field && { name: to, lat: field.lat, lon: field.lon }].filter(Boolean);
  }

  function work(world, flight) {
    const lookups = lookupsFor(world);
    const track = lookups.track(flight.id);
    if (!track) return null;
    const { facts } = flight;
    const filed = facts.lateral.values.route?.length || facts.lateral.values.fix ? [] : filedFixes(filedOf(flight.id));
    const { holder } = facts.control.values;
    if (holder === null || !track.airborne) {
      const left = fixesLeft(facts, track, pointOf, filed);
      return { fix: left[0] ?? null, position: null, way: wayTo(flight, left, track, lookups) };
    }
    const way = wayOf({ facts, track, pointOf, areas: lookupsFor.areas, isOwn: lookups.ownAreas(holder), filed });
    return { fix: way.rest[0] ?? null, position: way.next, way: wayTo(flight, way.rest, track, lookups) };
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
