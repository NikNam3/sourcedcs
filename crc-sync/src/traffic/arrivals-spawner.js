'use strict';

// New arrivals (docs/superpowers/specs/2026-12-25-ifr-arrivals-design.md §7): for every field of `settings.arrivals` about `perHour` an hour,
// each field on its own clock. No field is named here: one takes part by its record there, a published approach and a runway in use.
//   - an arrival is cleared over its way to the fix its approach starts at (4-6-1) and is made by the first Center, as an overflight is;
//     whoever works the airspace after that works it
//   - none while `most` are on their way or MOST_DOWN stand there: DCS lands nobody without a parking place
//   - the time between two is spread by half of it, so no pattern is heard; one try a tick, TRIES at most, then again after WAIT_MS
//   - why a field gets none is logged once, until it got one

const { approachInUse } = require('../flight/approach-in-use.js');
const { CRUISE_FT, sortPoints } = require('./draw-route.js');
const { drawWayIn, wayInOver } = require('./draw-arrival.js');
const { drawArrivalType, drawArrival } = require('./draw-flight.js');

const HOUR_MS = 3_600_000;
const WAIT_MS = 60_000;
const TRIES = 40;
const MOST_DOWN = 3;

/**
 * @param {object} d
 * @param {object} d.settings settings.js @param {{ world() }} d.store @param {Function} d.lookupsFor the flight runtime's, with `areas`
 * @param {{ endsOfField(field), endGeometry(end) }} d.directory @param {Function} d.makeFlight make-flight.js @param {object} d.newFlight new-flight.js
 * @param {{ atField(field) }} d.fleet @param {() => string[]} d.refusedEnds the runway ends DCS lands nobody on (landing-ends.js)
 * @param {() => object[]} d.points points/published-points.js all() @param {{ ready(), pointOf(name) }} d.geometry the fleet's
 * @param {{ now() }} d.clock the mission clock @param {() => number} d.random [0, 1) @param {{ warn }} d.log
 * @returns {{ tick(): void }}
 */
function createArrivalsSpawner({ settings, store, lookupsFor, directory, makeFlight, newFlight, fleet, refusedEnds, points, geometry, clock, random, log }) {
  const ownersAt = lookupsFor.areas.areaAt;
  const fields = settings.arrivals.filter(rule => rule.perHour > 0)
    .map(rule => ({ field: rule.field, rule, everyMs: HOUR_MS / rule.perHour, nextAt: null, looking: null, told: null }));

  /** The charts' procedure an arrival heads for, or why there is none. */
  function procedureAt(field) {
    if (!geometry.ready()) return { why: 'no mission, no airspace or no transition altitude' };
    const world = store.world();
    const lookups = lookupsFor(world);
    const approach = approachInUse({ world, lookups, ends: directory.endsOfField(field), refusedEnds: refusedEnds() });
    return approach ? { procedure: lookups.procedure(approach.type, approach.runwayEnd) } : { why: 'no runway in use with a published approach' };
  }

  /** What a look needs, `{ procedure, sorted }`, or why it is none. */
  function readyAt({ field, rule }) {
    const found = procedureAt(field);
    if (found.why) return found;
    const { onTheWay, down } = fleet.atField(field);
    if (onTheWay >= rule.most || down >= MOST_DOWN) return { isFull: true };
    const { threshold } = found.procedure;
    const center = ownersAt({ ...threshold, altFt: CRUISE_FT })[0]?.facilityId ?? null;
    const sorted = center === null ? null : sortPoints(points(), ownersAt, center);
    return sorted ? { procedure: found.procedure, sorted } : { why: 'the published points give no way to it' };
  }

  /** @returns {{ isMade?: boolean, why?: string }} */
  function appear({ field, rule }, { procedure, sorted }) {
    const type = drawArrivalType({ random, settings, rule });
    const { starts } = procedure;
    const start = starts.find(s => s.name === type.approach.start) ?? (starts.length === 1 ? starts[0] : null);
    const place = start && geometry.pointOf(start.fix);
    if (!place) return { why: `the fix the approach starts at is not known: ${start?.fix ?? type.approach.start}` };
    const way = drawWayIn(random, sorted, { name: start.fix, lat: place.lat, lon: place.lon });
    const flight = way && drawArrival({ random, type, level: way.level, taken: newFlight.isTaken });
    const route = flight && wayInOver(way.fixes, flight.level * 100, ownersAt);
    const first = route && newFlight.firstOf(route.sectors);
    if (!first || !newFlight.isClear(route.start, flight.level * 100)) return {};
    return { isMade: makeFlight(first, flight, { fixes: route.fixes, start: route.start, hdg: route.startHdg, field }) !== null };
  }

  function tell(at, why) {
    if (at.told !== why) log.warn('no arrivals', { field: at.field, reason: why });
    at.told = why;
  }

  function look(at, now) {
    at.looking ??= { ...readyAt(at), tries: 0 };
    const { looking } = at;
    looking.tries += 1;
    const { isMade = false, why = looking.why } = looking.sorted ? appear(at, looking) : {};
    if (why) tell(at, why);
    if (isMade) at.told = null;
    if (!isMade && !why && looking.sorted && looking.tries < TRIES) return;
    at.nextAt = now + (isMade ? at.everyMs * (0.5 + random()) : WAIT_MS);
    at.looking = null;
  }

  return {
    tick() {
      const now = clock.now();
      for (const at of fields) {
        if (at.nextAt === null || now < at.nextAt - 1.5 * at.everyMs - WAIT_MS) { at.nextAt = now + at.everyMs * random(); at.looking = null; } // a start, or the clock set back
        if (now >= at.nextAt) look(at, now);
      }
    },
  };
}

module.exports = { createArrivalsSpawner };
