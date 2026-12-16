'use strict';

// The permissions to enter that come and go by themselves (docs/wip/DES-AIRSPACE.md §3.3, §3.4), as world inputs on the flights'
// airspaceEntry relations; the 1 Hz flight tick sends them. Pure.
//   overEntries   a permission for a block that no longer runs, its booking cancelled included; one for a place without
//                 bookings when the flight, seen inside, has left. Nothing while the airspaces are unknown.
//   dueGrants     a booked callsign whose block is hot, unless the flight has a permission there already, or that booking had
//                 its say for it: a controller took it back, or moved the flight to another block

const { entriesOf, airspaceOf } = require('../flight/airspace-reads.js');
const { sameCallsign } = require('./callsigns.js');
const { isBookable } = require('./kinds.js');

const activeFlights = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE');
const input = (subjectId, kind, args, relationId) => ({ source: 'world', subjectId, relation: 'airspaceEntry', kind, args, ...(relationId ? { relationId } : {}) });

/** What becomes of one permission in force: an input, or null. */
function overEntry(flight, { relation, airspaceId }, areas, pointOf) {
  const { bookingId, entered } = relation.values;
  const end = (reason) => input(flight.id, 'end', { reason }, relation.id);
  if (bookingId !== null) return areas.running(airspaceId).some(b => b.id === bookingId) ? null : end('OVER');
  if (!areas.get(airspaceId)) return end('OVER');
  const inside = areas.isInside(airspaceId, pointOf(flight.id));
  if (inside === null || inside === entered) return null;
  return inside ? input(flight.id, 'enter', {}, relation.id) : end('LEFT');
}

/**
 * @param {object} world the flight world  @param {object} areas areas.js
 * @param {(flightId: string) => { lat, lon, altFt }|null} pointOf where its track is
 * @returns {object[]} engine inputs
 */
function overEntries(world, areas, pointOf) {
  if (areas.state() === 'NONE') return [];
  return activeFlights(world).flatMap(f => entriesOf(world, f.id).map(e => overEntry(f, e, areas, pointOf)).filter(Boolean));
}

/** Whether a controller has settled for the flight what the booking would give. */
const hadItsSay = (relation, bookingId) => relation.values.earlier.includes(bookingId)
  || (relation.values.bookingId === bookingId && relation.values.reason !== 'OVER');

/** @returns {object[]} engine inputs; at most one permission per flight and airspace */
function dueGrants(world, areas) {
  const hot = areas.all().filter(isBookable).flatMap(a => areas.running(a.airspaceId)).filter(b => b.callsigns.length > 0);
  if (hot.length === 0) return [];
  const entries = Object.values(world.relations).filter(r => r.kind === 'airspaceEntry');
  return activeFlights(world).flatMap(flight => {
    const own = entries.filter(r => r.parties.some(p => p.flightId === flight.id));
    const taken = new Set(own.filter(r => r.state === 'GRANTED').map(airspaceOf));
    return hot.flatMap(({ id, airspaceId, callsigns }) => {
      if (taken.has(airspaceId) || !callsigns.some(c => sameCallsign(c, flight.callsign)) || own.some(r => hadItsSay(r, id))) return [];
      taken.add(airspaceId);
      return [input(flight.id, 'grant', { airspace: airspaceId, bookingId: id })];
    });
  });
}

module.exports = { overEntries, dueGrants };
