'use strict';

// New flights (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5): keeps about `settings.flights` in one Center.
// A flight is made as a controller would make it: its first Center's strip, its clearance and its level typed through the one
// way to type (flight-runtime/commands.js), then its aircraft given to the fleet at the outer edge. Whatever it needs to know
// it reads from the strips, the tracks and who works; it keeps only when it looks next.
//   - every EVERY_MS of mission time it looks for one flight, one try a tick and TRIES at most: a try takes long
//     (draw-route.js)
//   - its first Center is one an automatic controller works; NEAR_NM around its place nobody is at its level
//   - the number counts where humans work (room.js aimOf): the sectors of the Center they have, and every new flight leads through
//     one of them; the whole Center while nobody works any
//   - no flight goes where flights hold, and none that would make more than one over `settings.flights` there: with one over
//     allowed their mean is about the number asked for
//   - a flight lost in DCS has no track and counts no more, whoever still holds its strip
//   - with no mission, no airspace or no points there is no traffic; that is logged once until a flight was made again

const { haversineM } = require('../geo.js');
const { callsignOf, callsignHolder } = require('../flight/engine/callsigns.js');
const { wakeCategoryForType } = require('../aircraft/aircraft-data');
const { sortPoints, drawWay, routeOver } = require('./draw-route.js');
const { drawFlight } = require('./draw-flight.js');
const { aheadOf, heldFor, aimOf, mostDuring } = require('./room.js');

const M_PER_NM = 1852;
const EVERY_MS = 60_000;
const TRIES = 40;
const NEAR_NM = 15;
const LEVEL_FT = 1000;

/**
 * @param {object} d
 * @param {object} d.settings settings.js
 * @param {{ create, enter, end }} d.commands flight-runtime/commands.js
 * @param {{ world() }} d.store the flight store
 * @param {(world) => object} d.lookupsFor flight-runtime/lookups.js, with `areas`
 * @param {{ positionsOf(facilityId): string[] }} d.directory the facility directory
 * @param {{ add(aircraft) }} d.fleet fleet.js
 * @param {{ getAll() }} d.trackStore src/tracks.js
 * @param {(pos) => 'HUMAN'|'AUTOMATIC'|'NOBODY'} d.whoWorks flight-runtime/who-works.js
 * @param {(callsign) => boolean} d.hasOpenPlan whether a filed plan has the callsign
 * @param {() => object[]} d.points points/published-points.js all()
 * @param {{ ready(), pointOf(name), pressureAltFt(altM) }} d.geometry the fleet's
 * @param {{ now(): number }} d.clock the mission clock
 * @param {() => number} d.random [0, 1)
 * @param {{ warn }} d.log
 * @returns {{ tick(): void }}
 */
function createSpawner({ settings, commands, store, lookupsFor, directory, fleet, trackStore, whoWorks, hasOpenPlan, points, geometry, clock, random, log }) {
  const ownersAt = lookupsFor.areas.areaAt;
  let nextAt = null;
  let looking = null; // { sorted, tries, since } while it looks for a flight
  let told = false;

  const isTaken = (callsign) => callsignHolder(store.world(), callsign) !== null || hasOpenPlan(callsign)
    || trackStore.getAll().some(t => callsignOf(t.callsign) === callsign);

  const isClear = (start, levelFt) => trackStore.getAll().every(t => haversineM(start.lat, start.lon, t.lat, t.lon) >= NEAR_NM * M_PER_NM
    || Math.abs((geometry.pressureAltFt(t.alt) ?? levelFt) - levelFt) >= LEVEL_FT);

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

  /** The strip made and cleared at `pos`; its flight id, or null when something was refused. */
  function stripAt(pos, flight, route) {
    const by = { hat: pos, sessionHats: [pos] };
    const refused = (act, out) => {
      log.warn('a traffic flight was refused', { position: pos, callsign: flight.callsign, act, refusal: out.refusal.refusal, detail: out.refusal.detail });
      return null;
    };
    const made = commands.create({ ...by, callsign: flight.callsign, rules: 'IFR', airborne: true,
      aircraft: { type: flight.type, wake: wakeCategoryForType(flight.type) || null, military: flight.military } });
    if (!made.ok) return refused('create', made);
    for (const text of [`C VIA ${route.fixes.join(' ')}`, `C ${route.fixes.at(-1)}`, String(flight.level)]) {
      const out = commands.enter({ ...by, subjectId: made.flightId, text });
      if (out.ok) continue;
      commands.end({ ...by, subjectId: made.flightId });
      return refused(text, out);
    }
    return made.flightId;
  }

  /** @returns {boolean} whether a flight over the way's fixes is in the air now */
  function appear(way) {
    const flight = drawFlight({ random, settings, route: way, taken: isTaken });
    if (!flight) return false;
    const aim = aimOf({ facilityId: settings.inside, directory, whoWorks });
    const aimed = (pos) => aim.includes(pos);
    const route = routeOver(way.fixes, flight.level * 100, ownersAt, aimed);
    if (!route) return false;
    const owners = route.sectors[0].ownerPositionIds;
    if (owners.length !== 1 || whoWorks(owners[0]) !== 'AUTOMATIC') return false;
    if (!isClear(route.start, flight.level * 100) || !hasRoom(route, flight.cruiseKt, aimed)) return false;
    const flightId = stripAt(owners[0], flight, route);
    if (flightId === null) return false;
    fleet.add({ id: flightId, flightId, cruiseKt: flight.cruiseKt, ...route.start, levelFt: flight.level * 100, hdg: route.startHdg, kt: flight.cruiseKt,
      dcsType: flight.dcsType, paint: flight.paint, fuelKg: flight.fuelKg });
    return true;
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
