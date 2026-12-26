'use strict';

// A flight's way as the lists on the map need it: every airspace within reach (flight/airspaces-ahead.js) and where it lands. Worked out once per flight
// every KEEP_S of the mission clock and at every change of the flight, for all sessions: what differs from one to the next is only whose airspace is
// their own (list-rows.js).

const { wholeWayOf } = require('../../automation/way-ahead.js');
const { SLOWEST_KT, reachNm, downTo, airspacesAhead } = require('../../flight/airspaces-ahead.js');
const { filedFixes, landingPlace } = require('../way-ends.js');
const { fixAt } = require('../track-geometry.js');

const KEEP_S = 5;

/**
 * @param {{ pointIndex: () => object|null, lookupsFor: ((world) => object) & { areas }, filedOf: (flightId) => object|null, clock: { now() },
 *   endGeometry: (end) => { threshold }|null }} deps
 * @returns {(world: object, flightId: string) => { from: number, kt: number, isHolding: boolean, legs: object[], stretches: object[],
 *   lands: { field: string, nm: number }|null }|null} `from` the mission time it was worked out; null on the ground, without a track, too slow
 */
function createWays({ pointIndex, lookupsFor, filedOf, clock, endGeometry }) {
  const kept = new WeakMap(); // the flight as it is now -> { at, way }
  const pointOf = (name) => fixAt(pointIndex(), name);

  function work(world, flight) {
    const track = lookupsFor(world).track(flight.id);
    if (!track?.airborne || !(track.groundSpeedKt >= SLOWEST_KT)) return null;
    const { facts } = flight;
    const plan = filedOf(flight.id);
    const place = landingPlace(facts, plan, pointIndex(), endGeometry);
    const { legs, heightAt } = wholeWayOf({ facts, track, pointOf, filed: filedFixes(facts, plan), endAt: place?.at ?? null });
    const landNm = place ? legs.at(-1).toNm : null;
    return { from: clock.now(), kt: track.groundSpeedKt, isHolding: facts.lateral.state === 'HOLDING', legs,
      stretches: airspacesAhead({ legs, heightAt: place ? downTo(heightAt, landNm) : heightAt, areas: lookupsFor.areas, reachNm: reachNm(track.groundSpeedKt) }),
      lands: place ? { field: place.field, nm: landNm } : null };
  }

  return (world, flightId) => {
    const flight = world.flights[flightId];
    const at = Math.floor(clock.now() / 1000 / KEEP_S);
    const known = kept.get(flight);
    if (known?.at === at) return known.way;
    const way = work(world, flight);
    kept.set(flight, { at, way });
    return way;
  };
}

module.exports = { createWays };
