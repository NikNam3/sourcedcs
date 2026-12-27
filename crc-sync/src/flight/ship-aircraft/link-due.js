'use strict';

// Ship aircraft and flights that belong together (ADR 0220), asked once a second (flight-runtime/ships/aircraft-feed.js). Pure;
// nothing is guessed, and a tie somebody made is never changed.
//   linkInputs(world, lookups) -> Input[]     the DCS unit is the key: a flight's track is the unit of a ship aircraft that has no flight (not one on deck while
//                                    others are up as that flight); or
//                                    the one ship aircraft of a flight has no unit yet, and its track is one; or DCS calls
//                                    a jet nobody knows what the visitor is called that she waits for and does not see (unlocated.js); or a filed plan
//                                    has the callsign of a jet on the launch list (filed.js)
//   flightsToMake(world, lookups) -> [{ callsign, rules, holder, airborne, shipAircraft, aircraft }]   one for each ship aircraft on the
//                                    launch list, launched or on its way back that has no flight, for engine/create.js. Its callsign is
//                                    DCS's, else its side number; with neither, or while a live flight has it, none (LINK is offered). Nor for one that comes
//                                    down while she waits for one she does not see: it may be that one.
//                                    The tanker's callsign is the one in her file, and it is Departure's all the way (CV NATOPS 6.10).
//                                    On its way out it is Departure's in every Case (CV NATOPS 5.13), on its way back Marshal's, or the Air Boss's
//                                    once it comes down in Case I. VFR in Case I, else IFR (`local`). Military: who uses her deck is a State aircraft (1-2-1)
//   The side number of a jet without one is its nose number in the mission, else that of the jet of the air wing it took (sideFor). `beacon` is the
//   code of its side number, when it has one and nobody else has it (squawk.js); a filed plan's flight gets it with a link of its own

const { ROLES } = require('../../facility/roles.js');
const { callsignOf, callsignHolder } = require('../engine/callsigns.js');
const { caseOf } = require('../ship/reads.js');
const { isTanker } = require('../ship/tankers.js');
const { allOf, isOnDeck, isUp, shipAircraftOfFlight } = require('./reads.js');
const { filedAs } = require('./filed.js');
const { twinOf, sameCallsign, unlocatedAt } = require('./unlocated.js');
const { unitOfFlight } = require('./visitor.js');
const { freeCodeOf, codesDue } = require('./squawk.js');
const { sideFor } = require('./side.js');

const isActive = (record) => record.life.state === 'ACTIVE';
const link = (subjectId, changes) => ({ source: 'world', link: { subjectId, ...changes } });

/** It stands on deck while others are up as this flight: it has landed, and the flight is theirs until they have. */
const isOthers = (world, flight, its) => isUp(flight) && isOnDeck(world, its) && shipAircraftOfFlight(world, flight.id).length > 0
  && !twinOf(world, its, flight.id);

/** The jets on the launch list without a flight whose callsign a filed plan has: they fly as that. */
const filedFor = (world, lookups) => allOf(world).filter(a => isActive(a) && a.flightId === null && a.facts.launch.state !== 'NONE' && isOnDeck(world, a)).flatMap((a) => {
  const name = nameOf(a, lookups), flight = name === null ? null : filedAs(world, name, a.ship, lookups);
  return flight ? [link(a.id, { flightId: flight.id })] : [];
});

function linkInputs(world, lookups) {
  const aircraft = allOf(world).filter(isActive);
  const byUnit = Object.values(world.flights).filter(isActive).flatMap((flight) => {
    const unit = unitOfFlight(flight);
    if (unit === null) return [];
    const its = aircraft.find(a => a.unit === unit);
    if (its) return its.flightId === null && !isOthers(world, flight, its) ? [link(its.id, { flightId: flight.id })] : [];
    const flown = aircraft.filter(a => a.flightId === flight.id);
    return flown.length === 1 && flown[0].unit === null ? [link(flown[0].id, { unit })] : [];
  });
  const sides = aircraft.filter(a => a.side === null).flatMap((a) => { const side = sideFor(world, a, lookups); return side === null ? [] : [link(a.id, { side })]; });
  return [...sides, ...byUnit, ...sameCallsign(world, lookups).map(({ jet, flightId }) => link(jet.id, { flightId })), ...filedFor(world, lookups), ...codesDue(world, lookups).map(({ aircraft: a, code }) => link(a.id, { code }))];
}

/** What the ship calls it without a flight: DCS's callsign, else its side number, else null. */
const nameOf = (aircraft, lookups) => (isTanker(aircraft) ? lookups.tankerCallsign(aircraft.ship, aircraft.side) : null) ?? callsignOf((aircraft.unit === null ? null : lookups.unit(aircraft.unit))?.callsign) ?? aircraft.side;

/** Who has it: `{ rules, role }` by its way and the ship's Case. */
function whoHas(world, aircraft) {
  const { ship, facts } = aircraft;
  const isBack = facts.recovery.state !== 'NONE';
  const isCaseOne = caseOf(world, ship, isBack ? 'recovery' : 'launch') === 1;
  const role = isTanker(aircraft) || !isBack ? ROLES.CV_DEP : isCaseOne && facts.recovery.state === 'COMMENCED' ? ROLES.CV_PRIFLY : ROLES.CV_MARSHAL;
  return { rules: isCaseOne ? 'VFR' : 'IFR', role };
}

function flightsToMake(world, lookups) {
  return allOf(world).filter(a => isActive(a) && a.flightId === null && (a.facts.launch.state !== 'NONE' || (a.facts.recovery.state !== 'NONE' && unlocatedAt(world, a.ship).length === 0)))
    .flatMap((a) => {
      const callsign = nameOf(a, lookups);
      const { rules, role } = whoHas(world, a);
      const holders = lookups.positionsWithRole(role).filter(p => lookups.shipsOf(p).includes(a.ship));
      if (callsign === null || holders.length !== 1 || callsignHolder(world, callsign)) return [];
      const beacon = freeCodeOf(world, a, lookups);
      return [{ callsign, rules, holder: holders[0], airborne: !isOnDeck(world, a), shipAircraft: a.id, aircraft: { type: a.type, military: true }, ...(beacon && { beacon }) }];
    });
}

module.exports = { linkInputs, flightsToMake };
