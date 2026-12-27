'use strict';

// New departures (docs/adr/0221): for every field of `settings.departures` about `perHour` an hour, each field on its own clock. Two steps that
// know nothing of each other:
//   file      a plan goes to the SOT, and its strip posts at the field like any other
//   place     a strip on the ground whose plan we filed and that has no aircraft gets one, cold in a free parking place. So a restart between the
//             two loses nothing
// Nobody is filed while `most` are still on the ground, a player's aircraft stands or rolls there (human, 2026-12-26), no runway is in use
// for departures, no parking place is free, or nobody can be moved on our word. Why a field gets none is logged once, until it got one.

const { CRUISE_FT, sortPoints } = require('./draw-route.js');
const { drawWayOut } = require('./draw-departure.js');
const { drawArrivalType, drawArrival } = require('./draw-flight.js');
const { trafficPlan, FILER } = require('./traffic-plan.js');
const { COLD } = require('./phase.js');

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const LEAD_MS = 10 * MINUTE_MS;
const WAIT_MS = MINUTE_MS;
const POSTS_MS = 2 * MINUTE_MS;  // a plan that has no strip by then is not waited for
const TRIES = 20;

/**
 * @param {object} d
 * @param {object} d.settings settings.js @param {{ world() }} d.store @param {Function} d.lookupsFor the flight runtime's, with `areas`
 * @param {{ endsOfField(field), endGeometry(end) }} d.directory @param {object} d.newFlight new-flight.js @param {object} d.fleet fleet.js
 * @param {{ filedBy(flightId): string|null, filedOf(flightId) }} d.planLink @param {{ send }|null} d.sot @param {object} d.taxiing taxiing.js
 * @param {{ isPlayerOnTheGround(field): boolean }} d.runway runway-watch.js @param {() => object[]} d.points @param {{ ready() }} d.geometry
 * @param {(field: string, id: number) => { lat, lon }} d.spotAt @param {{ now() }} d.clock mission time @param {{ now() }} d.wallClock
 * @param {() => number} d.random @param {{ warn }} d.log
 * @returns {{ tick(): void }}
 */
function createDeparturesSpawner({ settings, store, lookupsFor, directory, newFlight, fleet, planLink, sot, taxiing, runway, points, geometry, spotAt, clock,
  wallClock, random, log }) {
  const fields = settings.departures.filter(rule => rule.perHour > 0)
    .map(rule => ({ field: rule.field, rule, everyMs: HOUR_MS / rule.perHour, nextAt: null, told: null, filed: null }));
  const types = [...settings.civilTypes, ...settings.militaryTypes, ...settings.arrivalTypes];
  const active = () => Object.values(store.world().flights).filter(f => f.life.state === 'ACTIVE');

  function whyNot({ field, rule, filed }) {
    if (!sot) return 'no SOT to file a plan with';
    if (!geometry.ready()) return 'no mission, no airspace or no transition altitude';
    if (!taxiing.isReady(field)) return 'nobody is moved on our word there';
    if (taxiing.departureEndOf(field) === null) return 'no one runway end in use for departures';
    if (runway.isPlayerOnTheGround(field)) return 'a player is on the ground';
    return fleet.outAt(field) + (filed ? 1 : 0) >= rule.most ? 'FULL' : null;
  }

  /** One flight and its way, or null: nothing fitted. */
  function draw({ field, rule }) {
    const from = directory.endGeometry(taxiing.departureEndOf(field)).threshold;
    const ownersAt = lookupsFor.areas.areaAt;
    const center = ownersAt({ ...from, altFt: CRUISE_FT })[0]?.facilityId ?? null;
    const sorted = center && sortPoints(points(), ownersAt, center);
    if (!sorted) return null;
    const type = drawArrivalType({ random, settings, rule });
    if (taxiing.spotFor(field, type.dcsType) === null) return null;
    for (let i = 0; i < TRIES; i += 1) {
      const way = drawWayOut(random, sorted, { name: field, ...from });
      const flight = way && drawArrival({ random, type, level: way.level, taken: newFlight.isTaken });
      if (flight) return { flight, fixes: way.fixes };
    }
    return null;
  }

  function file(at) {
    const drawn = draw(at);
    if (!drawn) return 'no free parking place, or no way out over the published points';
    const { flight, fixes } = drawn;
    const { to } = at.rule;
    const plan = trafficPlan(flight, { from: at.field, to: to[Math.floor(random() * to.length)], fixes, atMs: wallClock.now() + LEAD_MS });
    at.filed = { callsign: flight.callsign, until: wallClock.now() + POSTS_MS };
    Promise.resolve().then(() => sot.send('flight-plans', 'dd1801', { op: 'file', plan }, { ...FILER }))
      .then((answer) => { if (!answer?.ok) throw new Error(answer?.error ?? 'refused'); })
      .catch((e) => { at.filed = null; log.warn('a departure\'s plan was not filed', { callsign: flight.callsign, reason: e?.message }); });
    return null;
  }

  function look(at, now) {
    const why = whyNot(at) ?? file(at);
    if (why && why !== 'FULL' && at.told !== why) log.warn('no departures', { field: at.field, reason: why });
    if (why !== 'FULL') at.told = why;
    at.nextAt = now + (why ? WAIT_MS : at.everyMs * (0.5 + random()));
  }

  /** The aircraft of a strip that has none yet. */
  function place(flight) {
    const field = planLink.filedOf(flight.id)?.departure ?? null;
    if (!fields.some(f => f.field === field) || !taxiing.isReady(field)) return;
    const type = types.find(t => t.type === flight.aircraft.type);
    const spot = type ? taxiing.spotFor(field, type.dcsType) : null;
    if (spot === null) return;
    const prefix = Object.keys(type.paints).find(p => flight.callsign.startsWith(p)) ?? Object.keys(type.paints)[0];
    fleet.add({ id: flight.id, flightId: flight.id, ground: { field, spot, isIn: false }, step: COLD, ...spotAt(field, spot), levelFt: 0, hdg: 0, kt: 0,
      cruiseKt: type.cruiseKt, dcsType: type.dcsType, paint: type.paints[prefix], fuelKg: type.fuelKg });
  }

  return {
    tick() {
      if (!fields.length) return;
      const now = clock.now();
      for (const f of active()) {
        if (f.facts.surface.state === 'PARKED' && planLink.filedBy(f.id) === FILER.sub && !fleet.has(f.id)) place(f);
      }
      for (const at of fields) {
        if (at.filed && (active().some(f => f.callsign === at.filed.callsign) || wallClock.now() > at.filed.until)) at.filed = null;
        if (at.nextAt === null || now < at.nextAt - 1.5 * at.everyMs - WAIT_MS) at.nextAt = now + at.everyMs * random(); // a start, or the clock set back
        if (now >= at.nextAt) look(at, now);
      }
    },
  };
}

module.exports = { createDeparturesSpawner };
