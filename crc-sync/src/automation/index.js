'use strict';

// The automatic controllers (docs/superpowers/specs/2026-12-22-center-overflights-design.md §4): once a second, for every
// traffic flight, the first duty that is due at a Position nobody human works, typed or answered through the same commands a
// controller's client uses (flight-runtime/commands.js). It decides from the strips, their requests and the tracks alone, and
// from the traffic's word that an aircraft is lost: a missing track does not say why it is missing. It keeps nothing but which
// refusals it has logged. One act per flight and tick: whoever answers sees each step.
//   - only a flight whose track is simulated: a player's flight offered to an empty Center waits, nobody there hears a player;
//     or one the traffic says is lost, which has no track any more
//   - the Positions that may act on it, in this order: the ones it is offered to, the one it was sent to, its holder
//   - an arrival, one made to land at a field, has duties of its own (arrival-duties.js), and is worked at that field's empty Positions
//     too (worked-by.js); so is a departure (departure-duties.js)
//   - what a duty needs from the way ahead is worked out when it asks: that walk is the slow part
//   - a refused act is logged once per flight and refusal, and tried again on the next tick
// Its duties are one small pure module per role (center-duties.js); a role of who-works.js without one stops start-up.

const { ROLES } = require('../facility/roles.js');
const { AUTOMATIC_ROLES } = require('../flight-runtime/who-works.js');
const { createInputWarnings } = require('../flight-runtime/world-inputs.js');
const { destinationFieldOf, departureFieldOf } = require('../flight/world-reads.js');
const { routeEndPast } = require('../flight/clearance-limit.js');
const { isOpen, compareIds } = require('../flight/requests.js');
const { centerDuty } = require('./center-duties.js');
const { arrivalDuty, GIVE_UP } = require('./arrival-duties.js');
const { departureDuty } = require('./departure-duties.js');
const { createArrivalPicture } = require('./arrival-picture.js');
const { createWorkedBy } = require('./worked-by.js');
const { wayOf } = require('./way-ahead.js');

const DUTIES = Object.freeze({ [ROLES.CTR]: centerDuty });

/**
 * @param {object} d
 * @param {(pos) => 'HUMAN'|'AUTOMATIC'|'NOBODY'} d.whoWorks flight-runtime/who-works.js
 * @param {{ enter, answer, end }} d.commands flight-runtime/commands.js
 * @param {(world) => object} d.lookupsFor flight-runtime/lookups.js
 * @param {{ world(), items(subjectId) }} d.store the flight store
 * @param {(name) => { lat, lon }|null} d.pointOf
 * @param {{ areaAt(point) }} d.areas lookupsFor.areas
 * @param {(flightId) => number|null} d.lostS the seconds since the flight's aircraft was lost, null when it is not (traffic/fleet.js)
 * @param {object} d.directory the facility directory @param {(lat, lon) => number|null} [d.groundFt] @param {() => object[]} [d.points] the published points
 * @param {(aircraftType: string) => string|null} [d.startOf] the approach start the type heads for
 * @param {(flightId) => { altitude: string|null }|null} [d.filedOf] its filed plan (plans/plan-link.js)
 * @param {{ now(): number }} d.clock the mission clock
 * @param {{ warn }} d.log
 * @param {object} [d.duties] role -> its duty function
 * @returns {{ tick(): void }}
 */
function createAutomation({ whoWorks, commands, lookupsFor, store, pointOf, areas, directory, groundFt = () => null, points = () => [], startOf = () => null, filedOf = () => null, lostS, clock, log, duties = DUTIES }) {
  for (const role of AUTOMATIC_ROLES) if (typeof duties[role] !== 'function') throw new Error(`src/automation: role ${role} is automatic and has no duties`);
  const warnings = createInputWarnings();
  const arrivals = createArrivalPicture({ directory, whoWorks, pointOf, groundFt, points });

  /** The requests by the flight they are about, oldest first. */
  function requestsBySubject(world) {
    const by = new Map();
    for (const r of Object.values(world.requests)) by.set(r.subjectId, [...(by.get(r.subjectId) ?? []), r]);
    for (const list of by.values()) list.sort((a, b) => compareIds(a.id, b.id));
    return by;
  }

  /** Who may have something to do for the flight, in order, each once. */
  function actorsOf(flight, requests) {
    const { control, frequency } = flight.facts;
    const offered = requests.filter(r => r.fact === 'control' && isOpen(r)).map(r => r.to);
    return [...new Set([...offered, frequency.values.position, control.values.holder])].filter(p => p !== null);
  }

  /** The first act due for the flight, `{ pos, act }`, or null. */
  function dueFor(flight, requests, track, world, lookups) {
    const { surface } = flight.facts;
    const field = track?.landsAt ?? (surface.state === 'LANDED' ? lookups.fieldOf(surface.values.runwayEnd) : null);
    const isDeparture = field === null && departureFieldOf(world, flight.id, lookups) !== null;
    const workedBy = createWorkedBy({ directory, whoWorks, coverOf: lookupsFor.cover.coverOf });
    for (const pos of actorsOf(flight, requests)) {
      const center = field === null && !isDeparture ? (whoWorks(pos) === 'AUTOMATIC' ? pos : null) : workedBy(pos);
      if (center === null) continue;
      const items = store.items(flight.id);
      const isOwnArea = lookups.ownAreas(center);
      const isOwn = field === null ? isOwnArea : (area) => isOwnArea(area) || area.ownerPositionIds.some(o => workedBy(o) === center);
      const picture = field === null ? null : arrivals.of({ flight, field, track, items, world, lookups, startName: startOf(flight.aircraft.type), now: clock.now() });
      const isLeaving = picture !== null && picture.misses >= GIVE_UP;
      const duty = picture !== null ? arrivalDuty : center === pos ? duties[lookups.roleOf(pos)] : departureDuty;
      const act = duty({ pos, flight, requests, items, lostS: lostS(flight.id), picture,
        way: () => wayOf({ facts: flight.facts, track, pointOf, areas, isOwn, endAt: field === null || isLeaving ? null : arrivals.threshold(field) }),
        filedLevel: () => /^F?(\d{3})$/.exec(filedOf(flight.id)?.altitude ?? '')?.[1] ?? null,
        onward: () => { const on = lookups.routes(pos, flight.id, destinationFieldOf(world, flight.id, lookups)).map(r => r.to).filter(to => to && workedBy(to) === center);
          return on.includes(center) ? center : on.length === 1 ? on[0] : null; },
        offers: (to) => lookups.routes(pos, flight.id, destinationFieldOf(world, flight.id, lookups)).some(r => r.to === to),
        clearedTo: routeEndPast(flight.facts, pointOf), now: clock.now() });
      if (act) return { pos, act };
    }
    return null;
  }

  function perform(flight, { pos, act }) {
    const by = { hat: pos, sessionHats: [pos] };
    const out = act.end ? commands.end({ ...by, subjectId: flight.id })
      : act.enter !== undefined ? commands.enter({ ...by, subjectId: flight.id, text: act.enter })
        : commands.answer({ ...by, requestId: act.requestId, answer: act.answer });
    if (out.ok) warnings.passed(flight.id);
    else if (warnings.first(flight.id, out.refusal.refusal)) {
      log.warn('automatic controller refused', { position: pos, callsign: flight.callsign, act: act.end ? 'end' : act.enter ?? act.answer,
        refusal: out.refusal.refusal, detail: out.refusal.detail });
    }
  }

  function tick() {
    const flights = Object.values(store.world().flights).filter(f => f.life.state === 'ACTIVE');
    warnings.keepOnly(flights.map(f => f.id));
    const requests = requestsBySubject(store.world()); // an act changes only the requests about its own flight
    for (const flight of flights) {
      const world = store.world();
      const lookups = lookupsFor(world);
      const track = lookups.aircraft(flight.id);
      const isTraffics = track?.simulated || lostS(flight.id) !== null;
      const due = isTraffics ? dueFor(flight, requests.get(flight.id) ?? [], track, world, lookups) : null;
      if (due) perform(flight, due);
    }
  }

  return { tick };
}

module.exports = { createAutomation };
