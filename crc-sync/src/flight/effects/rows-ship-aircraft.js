'use strict';

// Effect rows of the aircraft at a ship (state page machines O and R; ADR 0220).
//   41  a flight's control moves: it comes to a ship, or leaves her (ship-aircraft/visitor.js)
//   42  a ship aircraft is on its way out or on its way back, never both
//   43  it leaves the deck, or is seen flying: its flight is airborne with the first of them
//   44  the flight's traffic pattern follows an approach by eye (6.2, 6.3), a pass, and its end
//   45  two on one flight get different approach times: each gets its own flight (flightsToMake makes it), the flight stays with
//       the one its track is; with no track, the one given a time of its own leaves. A formation (FORM) needs X FORM first. With one time between them they come down as one flight
//   46  a Delta: one still above 7,000 ft on its way down goes back to hold, and who waits needs a new approach time
//   48  it is over with the last new time; by eye, where nobody has one, when the last one comes down
//       (one that ends: ship/waiting.js endsDelta)
//   47  a launch window that ran is over: who still stands on the list for it goes in the next one
//   56  off the deck: from the catapult on Departure has its flight, in every Case, when somebody else at the ship had it
//   57  who stands on the list without an event goes in the next launch, as soon as one is planned or it is listed. While one without
//       an event comes next, that is theirs; the tankers go by the windows (ship/tankers.js)

const { factChange, stateOf, input, row } = require('./kit.js');
const { GROUND } = require('../facts/surface-values.js');
const { endedBy } = require('./rows-ship.js');
const { ROLES } = require('../../facility/roles.js');
const { launches, isAhead, isOver } = require('../ship/windows.js');
const { isTanker } = require('../ship/tankers.js');
const { windowsOf, caseOf } = require('../ship/reads.js');
const { allOf, shipAircraftOf, flightOfShipAircraft } = require('../ship-aircraft/reads.js');
const { waiting, needsTime } = require('../ship/waiting.js');
const { leaveIfLast } = require('../ship-aircraft/over.js');
const { arrives, leaves, unitOfFlight } = require('../ship-aircraft/visitor.js');

const DELTA_ABOVE_FT = 7000;
const ON_LIST = ['LISTED', 'UP_AND_READY'];
const recoveryOf = (a) => a.facts.recovery;
const isComing = (a) => recoveryOf(a).state === 'COMMENCED';

/** The pattern of the flight, as far as this ship aircraft moves it. */
function patternInput(c, world) {
  const flight = flightOfShipAircraft(world, c.subjectId);
  if (!flight) return [];
  const pattern = stateOf(world, flight.id, 'pattern');
  const { ship } = world.shipAircraft[c.subjectId];
  if (c.to.state !== 'COMMENCED') return c.from.state === 'COMMENCED' ? leaveIfLast(world, c.subjectId) : [];
  const isPass = c.kind === 'waveOff' || (c.kind === 'passed' && !c.from.values.wavedOff);
  if (isPass) return pattern === 'GO_AROUND' ? [] : [input(flight.id, 'pattern', 'goAround')];
  return c.from.state !== 'COMMENCED' && pattern === 'NONE' && caseOf(world, ship) !== 3 ? [input(flight.id, 'pattern', 'inbound')] : [];
}

/** The one of two on the same record that needs a flight of its own, unlinked. */
function ownFlight(c, world) {
  const its = world.shipAircraft[c.subjectId];
  const apart = its.flightId === null ? [] : allOf(world).filter(a => a.id !== its.id && a.life.state === 'ACTIVE' && a.flightId === its.flightId
    && ![null, recoveryOf(its).values.approachAt].includes(recoveryOf(a).values.approachAt));
  if (apart.length === 0) return [];
  const leaving = its.unit !== null && its.unit === unitOfFlight(world.flights[its.flightId]) ? apart : [its];
  return leaving.map(a => ({ link: { subjectId: a.id, flightId: null } }));
}

/** Departure takes the flight over from another Position of the ship; one nobody has, or somebody ashore, stays as it is. */
function toDeparture(c, world, { lookups }) {
  const flight = flightOfShipAircraft(world, c.subjectId), control = flight?.facts.control, { ship } = world.shipAircraft[c.subjectId];
  const atShip = (role) => lookups.positionsWithRole(role).filter(p => lookups.shipsOf(p).includes(ship)), departure = atShip(ROLES.CV_DEP);
  if (control?.state !== 'HELD' || departure.length !== 1 || control.values.holder === departure[0] || !lookups.shipsOf(control.values.holder).includes(ship)) return [];
  return [input(flight.id, 'control', 'agree', { receiving: { position: departure[0] }, route: null, trigger: null })];
}

/** Those of `aircraft` that stand on the list without an event, into the ship's next launch. */
function joinNext(world, ship, aircraft) {
  const event = windowsOf(world, ship).find(w => launches(w) && !isOver(w))?.event ?? null;
  return event === null ? [] : aircraft.filter(a => ON_LIST.includes(a.facts.launch.state) && a.facts.launch.values.event === null && !isTanker(a))
    .map(a => input(a.id, 'launch', 'join', { event }));
}

module.exports = [
  row('41', 'local (ADR 0220)', (c, world, ctx) => (factChange(c, 'control', ['take', 'move'])
    ? [...leaves(world, c.subjectId, ctx), ...arrives(world, c.subjectId, ctx, c.from.values.holder)] : [])),

  row('42', 'local (ADR 0220)', (c, world) => {
    const now = world.shipAircraft?.[c.subjectId]?.facts;
    if (factChange(c, 'launch') && c.to.state !== 'NONE' && now.recovery.state !== 'NONE') return [input(c.subjectId, 'recovery', 'over')];
    return factChange(c, 'recovery') && c.to.state !== 'NONE' && now.launch.state !== 'NONE' ? [input(c.subjectId, 'launch', 'leave')] : [];
  }),

  row('43', 'CV NATOPS 5.13', (c, world) => {
    const flight = factChange(c, 'launch', ['off']) || factChange(c, 'recovery', ['seen']) ? flightOfShipAircraft(world, c.subjectId) : null;
    return flight && GROUND.includes(flight.facts.surface.state)
      ? [{ input: { source: 'world', subjectId: flight.id, fact: 'surface', kind: 'airborne', args: {} } }] : [];
  }),

  row('44', 'CV NATOPS 6.2, 6.3; P/CG GO AROUND', (c, world) => (factChange(c, 'recovery') ? patternInput(c, world) : [])),
  row('45', 'CV NATOPS 6.4.5; 2-1-13', (c, world) => (factChange(c, 'recovery', ['assign']) ? ownFlight(c, world) : [])),

  row('46', 'CV NATOPS 6.4.9', (c, world, ctx) => (factChange(c, 'delta', ['give'])
    ? [...shipAircraftOf(world, c.subjectId).filter(isComing)
      .filter(a => ctx.lookups.track(flightOfShipAircraft(world, a.id)?.id)?.altFt > DELTA_ABOVE_FT).map(a => input(a.id, 'recovery', 'delta')),
    ...waiting(world, c.subjectId).filter(a => recoveryOf(a).values.approachAt !== null).map(a => input(a.id, 'recovery', 'untime'))] : [])),

  row('48', 'CV NATOPS 6.4.9', (c, world) => {
    if (!factChange(c, 'recovery', ['assign', 'commence', 'seen', 'join'])) return [];
    const { ship } = world.shipAircraft[c.subjectId];
    return world.places[ship].facts.delta.state === 'DELTA' && !needsTime(world, ship) ? [input(ship, 'delta', 'clear')] : [];
  }),

  row('47', 'local', (c, world) => {
    const w = factChange(c, 'airPlan') ? endedBy(c) : null;
    if (!w || !launches(w) || w.event === null) return [];
    const event = windowsOf(world, c.subjectId).find(x => launches(x) && isAhead(x))?.event ?? null;
    return shipAircraftOf(world, c.subjectId).filter(a => ON_LIST.includes(a.facts.launch.state) && a.facts.launch.values.event === w.event)
      .map(a => input(a.id, 'launch', 'nextLaunch', { event }));
  }),

  row('56', 'CV NATOPS 5.13, 5.13.2.1', (c, world, ctx) => (factChange(c, 'launch', ['off']) ? toDeparture(c, world, ctx) : [])),

  row('57', 'local', (c, world) => {
    if (factChange(c, 'airPlan')) return joinNext(world, c.subjectId, shipAircraftOf(world, c.subjectId));
    const its = factChange(c, 'launch', ['list', 'plan']) ? world.shipAircraft[c.subjectId] : null;
    return its ? joinNext(world, its.ship, [its]) : [];
  }),
];
