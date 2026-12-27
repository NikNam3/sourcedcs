'use strict';

// Where a flight goes next, for the flight wire (docs/adr/0201): the fix it meets next on what it was cleared (without a cleared route,
// on what it filed), and for the controller who has it the Position whose airspace comes after their own. The way is the automatic
// Center's (automation/way-ahead.js); the strip's offers look along the course instead (flight/receivers.js). Worked out once per
// flight every KEEP_S of the mission clock, and at every change of the flight: the wire asks it for every session.
// `way` is the same as places, for the line on the map: the fixes ahead and the airport it goes to. Cleared for an approach, or going around, it flies the
// published way (flight/approach-ahead.js) and its route no longer: `fix` and `position` are of that way too (human, 2026-12-27).

const { wayAhead, wayOf, fixesLeft } = require('../automation/way-ahead.js');
const { fixAt } = require('./track-geometry.js');
const { isOnApproach, approachAhead } = require('../flight/approach-ahead.js');
const { clearedFtFrom } = require('../flight/read-subject.js');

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

  /** One on an approach: its way down, or round again. */
  function onApproach({ facts }, track, lookups) {
    const { lateral, control: { values: { holder } } } = facts;
    const { type, runwayEnd } = lateral.values.approach;
    const way = approachAhead(lateral, track, lookups.procedure(type, runwayEnd), endGeometry(runwayEnd)?.threshold ?? null);
    const fix = way.find(p => p.name !== null)?.name ?? null;
    if (holder === null || !track.airborne || !way.length) return { fix, position: null, way };
    const { next } = wayAhead({ track, fixes: way.slice(0, -1).map((_p, i) => i), pointOf: (i) => way[i], areas: lookupsFor.areas, isOwn: lookups.ownAreas(holder),
      clearedFt: clearedFtFrom(track.altFt, facts.vertical), endAt: way.at(-1) });
    return { fix, position: next, way };
  }

  function wayTo(flight, names) {
    const to = flight.facts.clearance?.values.destination ?? filedOf(flight.id)?.destination ?? null;
    const field = to === null ? null : pointIndex()?.airports?.get(to);
    return [...names.map(placed), field && { name: to, lat: field.lat, lon: field.lon }].filter(Boolean);
  }

  function work(world, flight) {
    const lookups = lookupsFor(world);
    const track = lookups.track(flight.id);
    if (!track) return null;
    const { facts } = flight;
    if (isOnApproach(facts.lateral)) return onApproach(flight, track, lookups);
    const filed = facts.lateral.values.route?.length || facts.lateral.values.fix ? [] : filedFixes(filedOf(flight.id));
    const { holder } = facts.control.values;
    if (holder === null || !track.airborne) {
      const left = fixesLeft(facts, track, pointOf, filed);
      return { fix: left[0] ?? null, position: null, way: wayTo(flight, left) };
    }
    const way = wayOf({ facts, track, pointOf, areas: lookupsFor.areas, isOwn: lookups.ownAreas(holder), filed });
    return { fix: way.rest[0] ?? null, position: way.next, way: wayTo(flight, way.rest) };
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
