'use strict';

// New flights (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5): keeps about `settings.flights` in one Center.
// The flight is made at its first Center (make-flight.js), its aircraft at the outer edge. Whatever it needs to know it reads from
// the strips, the tracks and who works; it keeps only when it looks next.
//   - every EVERY_MS of mission time it looks for one flight, one try a tick and TRIES at most: a try takes long
//     (draw-route.js)
//   - what every new aircraft has to be is new-flight.js's
//   - the number counts where humans work (room.js aimOf): the sectors of the Center they have, and every new flight leads through
//     one of them; the whole Center while nobody works any
//   - no flight goes where flights hold, and none that would make more than one over `settings.flights` there: with one over
//     allowed their mean is about the number asked for
//   - a flight lost in DCS has no track and counts no more, whoever still holds its strip
//   - with no mission, no airspace or no points there is no traffic; that is logged once until a flight was made again

const { sortPoints, drawWay, routeOver } = require('./draw-route.js');
const { drawDestination } = require('./draw-destination.js');
const { drawFlight } = require('./draw-flight.js');
const { aheadOf, heldFor, aimOf, mostDuring } = require('./room.js');

const EVERY_MS = 60_000;
const TRIES = 40;

/**
 * @param {object} d
 * @param {object} d.settings settings.js
 * @param {{ world() }} d.store the flight store
 * @param {(world) => object} d.lookupsFor flight-runtime/lookups.js, with `areas`
 * @param {{ positionsOf(facilityId): string[] }} d.directory the facility directory
 * @param {Function} d.makeFlight make-flight.js
 * @param {object} d.newFlight new-flight.js
 * @param {(pos) => 'HUMAN'|'AUTOMATIC'|'NOBODY'} d.whoWorks flight-runtime/who-works.js
 * @param {() => object[]} d.points points/published-points.js all()
 * @param {{ ready(), pointOf(name) }} d.geometry the fleet's
 * @param {{ now(): number }} d.clock the mission clock
 * @param {() => number} d.random [0, 1)
 * @param {{ warn }} d.log
 * @returns {{ tick(): void }}
 */
function createSpawner({ settings, store, lookupsFor, directory, makeFlight, newFlight, whoWorks, points, geometry, clock, random, log }) {
  const ownersAt = lookupsFor.areas.areaAt;
  let nextAt = null;
  let looking = null; // { sorted, tries, since } while it looks for a flight
  let told = false;

  /** The simulated flights: what each will cross, and the Position it holds for. */
  function flightsNow() {
    const world = store.world();
    const lookups = lookupsFor(world);
    return Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').flatMap(({ id, facts }) => {
      const track = lookups.aircraft(id);
      if (!track?.simulated) return [];
      const ahead = aheadOf({ facts, track, pointOf: geometry.pointOf, ownersAt });
      return [{ ahead, heldFor: heldFor({ facts, ahead }) }];
    });
  }

  function hasRoom(route, cruiseKt, aimed) {
    const flights = flightsNow();
    if (route.sectors.some(s => flights.some(f => s.ownerPositionIds.includes(f.heldFor)))) return false;
    const isAimed = (s) => s.ownerPositionIds.some(aimed);
    const crossed = route.sectors.filter(isAimed);
    const [{ fromNm }, { toNm }] = [crossed[0], crossed.at(-1)];
    const spans = flights.flatMap(f => f.ahead.filter(isAimed));
    return mostDuring(spans, { fromS: fromNm / cruiseKt * 3600, toS: toNm / cruiseKt * 3600 }) <= settings.flights;
  }

  /** @returns {boolean} whether a flight over the way's fixes is in the air now */
  function appear(way) {
    const flight = drawFlight({ random, settings, route: way, taken: newFlight.isTaken });
    if (!flight) return false;
    const aim = aimOf({ facilityId: settings.inside, directory, whoWorks });
    const aimed = (pos) => aim.includes(pos);
    const route = routeOver(way.fixes, flight.level * 100, ownersAt, aimed);
    if (!route) return false;
    const first = newFlight.firstOf(route.sectors);
    if (first === null || !newFlight.isClear(route.start, flight.level * 100) || !hasRoom(route, flight.cruiseKt, aimed)) return false;
    return makeFlight(first, flight, { fixes: route.fixes, start: route.start, hdg: route.startHdg, destination: drawDestination(random, flight.military ? settings.destinations.military : settings.destinations.civil, way.fixes) }) !== null;
  }

  /** The points sorted for a new look, or null, logged once. */
  function sortedNow() {
    const ready = geometry.ready();
    const sorted = ready ? sortPoints(points(), ownersAt, settings.inside) : null;
    if (!sorted && !told) {
      told = true;
      log.warn('no traffic', { reason: ready ? 'the published points give no route' : 'no mission, no airspace or no transition altitude' });
    }
    return sorted;
  }

  function look(now) {
    looking ??= { sorted: sortedNow(), tries: 0, since: now };
    const way = looking.sorted && drawWay(random, looking.sorted);
    looking.tries += 1;
    const made = way !== null && appear(way);
    if (made) told = false;
    if (made || !looking.sorted || looking.tries === TRIES) {
      nextAt = (made ? now : looking.since) + EVERY_MS;
      looking = null;
    }
  }

  function tick() {
    if (settings.flights === 0) return;
    const now = clock.now();
    if (nextAt === null || now < nextAt - EVERY_MS) { nextAt = now + EVERY_MS; looking = null; } // a start, or the clock set back
    if (now >= nextAt) look(now);
  }

  return { tick };
}

module.exports = { createSpawner };
