'use strict';

// What one controller is sent of the airspaces (docs/wip/DES-AIRSPACE.md §3.4): the rows ready to show, the outlines, and the words an
// area takes now, so a client works nothing out. Pure.
//   AreaView  { id, name, kind, type, airspaceClass, limits, alwaysHot, bookable, mayChange, geometry }; a route has `legs`
//             ({ fix, widthNm, limits }) and defaultWidthNm for its geometry, and no limits of its own; a jurisdiction area has
//             its `owners` and `floorFt`, its layer's place among the others (the sign-on map)
//   RowView   { key, airspaceId, bookingId, hot, block, start, end, callsigns, mayChange }; `hot` is null for a place without
//             bookings that a flight has a permission for, and for a prohibited area its using Position always has (H307, its
//             `+`; mayChange there: may let flights in and out); times are mission time, `1845`
//   callsign  { callsign, flightId, inside, waiting }; `waiting`: booked and hot, and nobody has a record of it yet

const { bandText } = require('./limits.js');
const { isBookable, isAlwaysHot } = require('./kinds.js');
const { mayChange, lettingInHat } = require('./authority.js');
const { sameCallsign } = require('./callsigns.js');
const { entriesOf } = require('../flight/airspace-reads.js');

/** How far ahead a booking is listed: a time has no date, so never a whole day. */
const AHEAD_MS = 12 * 3600_000;

const byText = (a, b) => (a < b ? -1 : Number(a > b));
const floorFt = ({ floor }) => (floor?.unit === 'FL' ? floor.value * 100 : floor?.value ?? 0);

function areaView(area, hats) {
  const isRoute = area.kind === 'ROUTE';
  const outline = isRoute
    ? { defaultWidthNm: area.defaultWidthNm, legs: area.legs.map(l => ({ fix: l.fix, widthNm: l.widthNm, limits: bandText(l) })) }
    : { geometry: area.geometry };
  return { id: area.airspaceId, name: area.name, kind: area.kind, type: area.type ?? null, airspaceClass: area.airspaceClass ?? null,
    ...(area.kind === 'JURISDICTION' && { owners: area.ownerPositionIds, floorFt: floorFt(area) }),
    limits: isRoute ? null : bandText(area), alwaysHot: isAlwaysHot(area), bookable: isBookable(area), mayChange: mayChange(area, hats), ...outline };
}

/** Every permission in force as `{ flight, airspaceId, bookingId }`, by callsign. */
function permissionsIn(world) {
  return Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').sort((a, b) => byText(a.callsign, b.callsign))
    .flatMap(flight => entriesOf(world, flight.id).map(e => ({ flight, airspaceId: e.airspaceId, bookingId: e.relation.values.bookingId })));
}

/**
 * @param {string[]} hats the session's Positions
 * @param {{ areas: object, world: object, pointOf: (flightId) => { lat, lon, altFt }|null, times: object }} d areas.js, the flight world, times.js
 * @returns {{ state: 'OK'|'OLD'|'NONE', areas: AreaView[], rows: RowView[], words: Object<string, string[]> }}
 */
function viewFor(hats, { areas, world, pointOf, times }) {
  const state = areas.state();
  if (state === 'NONE') return { state, areas: [], rows: [], words: {} };
  const all = areas.all().sort((a, b) => byText(a.airspaceId, b.airspaceId));
  const booked = all.filter(isBookable);
  const permissions = permissionsIn(world);
  const flightOf = (callsign) => Object.values(world.flights).find(f => f.life.state === 'ACTIVE' && sameCallsign(f.callsign, callsign)) ?? null;

  const letIn = ({ flight, airspaceId }, band) => ({ callsign: flight.callsign, flightId: flight.id,
    inside: areas.isInside(airspaceId, pointOf(flight.id), band) === true, waiting: false });
  const listed = (callsign, waiting) => ({ callsign, flightId: flightOf(callsign)?.id ?? null, inside: false, waiting });

  function bookingRow(area, b, hot) {
    const callsigns = hot
      ? [...permissions.filter(p => p.bookingId === b.id).map(p => letIn(p, b)), ...b.callsigns.filter(c => !flightOf(c)).map(c => listed(c, true))]
      : b.callsigns.map(c => listed(c, false));
    return { key: b.id, airspaceId: area.airspaceId, bookingId: b.id, hot, block: bandText(b), start: times.hhmm(b.startMs), end: times.hhmm(b.endMs), callsigns,
      mayChange: mayChange(area, hats) };
  }

  const hotRows = booked.flatMap(a => areas.running(a.airspaceId).sort((x, y) => floorFt(x) - floorFt(y)).map(b => bookingRow(a, b, true)));
  const coming = booked.flatMap(a => areas.coming(a.airspaceId).filter(b => b.startMs - times.realNow <= AHEAD_MS).map(b => ({ area: a, b })))
    .sort((x, y) => x.b.startMs - y.b.startMs);
  const unbooked = all.flatMap(area => {
    const callsigns = permissions.filter(p => p.bookingId === null && p.airspaceId === area.airspaceId).map(p => letIn(p));
    const lets = isAlwaysHot(area) && lettingInHat(area, hats) !== null;
    return callsigns.length === 0 && !lets ? [] : [{ key: area.airspaceId, airspaceId: area.airspaceId, bookingId: null, hot: null,
      block: area.kind === 'ROUTE' ? null : bandText(area), start: null, end: null, callsigns, mayChange: lets }];
  });
  const words = Object.fromEntries(booked.filter(a => mayChange(a, hats)).map(a => [a.airspaceId, areas.running(a.airspaceId).length > 0 ? ['COLD'] : ['HOT']]));
  return { state, areas: all.map(a => areaView(a, hats)), rows: [...hotRows, ...unbooked, ...coming.map(({ area, b }) => bookingRow(area, b, false))], words };
}

module.exports = { viewFor };
