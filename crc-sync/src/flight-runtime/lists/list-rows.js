'use strict';

// What the lists on the map say that no strip does (docs/superpowers/specs/2026-12-26-center-lists-design.md): of each flight when it comes into and
// leaves the airspace of the session's Positions, when it lands, and whether it departs from a field they release. One small row per flight:
//   { id, enters: { positions, isInside, at, fix }|null, exits: { position, at, fix }|null, lands: { field, at, nm }|null, departs: field|null, strip }
//   enters    a flight they do not hold: `positions` those of theirs whose airspace it is, `isInside` in it already, without a time;
//             none of one that is leaving it and with the next controller
//   exits     from there, or from where it is: `position` who has the airspace after theirs, null for nobody and for more than one (never a first match)
//   lands     `nm` still to fly
//   strip     only of a flight the session has no strip of: what a list says of it, in the shape of a record (STRIP). Never where it is or how high:
//             that is the radar picture's to give (docs/adr/0059)
// `at` is mission time to the minute (steady-times.js), null for one that holds: it leaves when it is told.
// The airspace of a Position is what the offers take for it (lookups.js ownAreas), and an empty approach's its Center covers.

const { exitOf, entryOf, fixNear, minutesTo, minutesToLand } = require('../../flight/airspaces-ahead.js');
const { groundFieldOf } = require('../../flight/facts/surface-field.js');
const { departureFieldOf } = require('../../flight/world-reads.js');
const { isOpen } = require('../../flight/requests.js');
const { createSteadyTimes } = require('./steady-times.js');

const MINUTE_MS = 60_000;
const DEPARTING = Object.freeze(['TAXIING', 'HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF']);
const STRIP_FACTS = Object.freeze(['rules', 'control', 'clearance', 'vertical', 'lateral', 'surface']);

const pick = (from, keys) => Object.fromEntries(keys.map(k => [k, from[k]]));

/** What a list says of a flight that is no strip of the session's (see the head). */
const stripOf = (flight, plan) => ({ ...pick(flight, ['id', 'callsign', 'aircraft', 'beacon', 'bindings']), facts: pick(flight.facts, STRIP_FACTS),
  filed: plan && pick(plan, ['departure', 'destination', 'altitude', 'route']) });

/**
 * @param {{ wayOf: Function, lookupsFor: ((world) => object) & { cover: { coverOf } }, directory, filedOf: (flightId) => object|null, clock: { now() } }} deps `wayOf` ways.js's
 * @returns {(world: object, hats: string[], hasStrip: (flightId: string) => boolean) => object[]}
 */
function createListRows({ wayOf, lookupsFor, directory, filedOf, clock }) {
  const steady = createSteadyTimes(clock);
  const { coverOf } = lookupsFor.cover;

  /** Who works the airspace: its owners, for an empty approach the Centers covering it. */
  const workersOf = (met) => [...new Set(met.flatMap(a => a.ownerPositionIds).flatMap(o => { const covers = coverOf(o); return covers.length ? covers : [o]; }))];

  /** Whose list it is: the Positions flights are handed to by the airspace, and their airspace. */
  function sessionOf(world, hats) {
    const lookups = lookupsFor(world);
    const mine = hats.filter(h => directory.inboundOf(h) !== null);
    const owns = mine.map(h => lookups.ownAreas(h));
    const isOwn = (area) => owns.some(own => own(area)) || area.ownerPositionIds.some(o => coverOf(o).some(p => mine.includes(p)));
    const releases = new Set(directory.fieldIds().filter(f => directory.endsOfField(f).some(e => mine.includes(lookups.releaseOwner(e)))));
    return { world, lookups, mine, isOwn, releases, key: mine.join() };
  }

  function timesOf(flight, way, s, isHeld) {
    if (!way) return { enters: null, exits: null, lands: null };
    const timeAt = (what, minutes) => (way.isHolding ? null : steady(`${flight.id} ${what} ${s.key}`, way.from + minutes * MINUTE_MS));
    const met = isHeld ? null : entryOf(way.stretches, s.isOwn);
    const out = isHeld || met ? exitOf(way.stretches, s.isOwn) : null;
    const next = out ? workersOf(out.met) : [];
    const isSentOn = met?.nm === 0 && next.includes(flight.facts.control.values.holder); // still in theirs, but with who comes next
    const [entry, exit] = isSentOn ? [null, null] : [met, out];
    return {
      enters: entry && { positions: workersOf(entry.met).filter(p => s.mine.includes(p)), isInside: entry.nm === 0, at: entry.nm > 0 ? timeAt('in', minutesTo(entry.nm, way.kt)) : null,
        fix: entry.nm > 0 ? fixNear(way.legs, entry.nm) : null },
      exits: exit && { position: next.length === 1 ? next[0] : null, at: timeAt('out', minutesTo(exit.nm, way.kt)), fix: fixNear(way.legs, exit.nm) },
      lands: way.lands && { field: way.lands.field, at: timeAt('lands', minutesToLand(way.lands.nm, way.kt)), nm: Math.round(way.lands.nm) },
    };
  }

  /** The field of theirs it departs from: on its way to the runway or asking for its release, then in the air until it is somebody else's. */
  function departureOf(flight, s, isNear, landing) {
    const { state, values } = flight.facts.surface;
    const asks = () => Object.values(s.world.requests).some(r => r.subjectId === flight.id && r.fact === 'clearance' && isOpen(r));
    const isOut = DEPARTING.includes(state) ? !values.afterLanding : state === 'PARKED' && asks();
    const field = isOut ? groundFieldOf(s.world, flight.id, s.lookups)
      : state === 'AIRBORNE' && isNear ? departureFieldOf(s.world, flight.id, s.lookups) : null;
    return s.releases.has(field) && (isOut || field !== landing) ? field : null;
  }

  return (world, hats, hasStrip) => {
    const s = sessionOf(world, hats);
    if (!s.mine.length) return [];
    const rows = [];
    for (const flight of Object.values(world.flights)) {
      if (flight.life.state !== 'ACTIVE') continue;
      const isShown = hasStrip(flight.id);
      const times = timesOf(flight, wayOf(world, flight.id), s, s.mine.includes(flight.facts.control.values.holder));
      const departs = departureOf(flight, s, isShown || times.enters !== null, times.lands?.field ?? null);
      if (!isShown && !times.enters && !departs) continue;
      if (!times.enters && !times.exits && !times.lands && !departs) continue;
      rows.push({ id: flight.id, ...times, departs, strip: isShown ? null : stripOf(flight, filedOf(flight.id)) });
    }
    return rows;
  };
}

module.exports = { createListRows };
