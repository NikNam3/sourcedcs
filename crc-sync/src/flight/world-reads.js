'use strict';

// Reads of the world the machines hold (mid review R2 M6). A row, a transition or a rule passes the world it works on,
// the draft of the item, so a read sees every change made before it in the same item; the Lookups answer only for what
// is outside the world (the directory, tracks, staffing, the clock, the late-bound plan reader, `isSharedCode`).
//   codeHeldBy(world, code, lookups)          the ACTIVE flight whose bound code (`clearance.values.code ?? beacon`,
//                                             questions.md Q35) it is, the lowest id if two hold it (codes.js: the
//                                             lower id keeps it); a shared code is nobody's (`lookups.isSharedCode`,
//                                             us-special-codes.js SHARED_CODES; ADR 0175 §7)
//   releaseSwitchOf(world, end)               the runway end's place fact `releaseSwitch` (DES §6.2), null with no place
//   runwayStatusOf(world, end)                the place fact `runwayStatus` of the runway `end` is an end of (the place's
//                                             `values.ends`), null with no such place
//   runwayUseOf(world, end)                   the end's place fact `runwayUse` as `{ use, approach }` (ADR 0189), null
//                                             with no place
//   endsInUse(world, ends)                    of `ends` (a field's, lookups.endsOfField), those in use, in that order, each
//                                             `{ end, use, approach }`: what the ATIS and the airport panel say
//   atisOf(world, field)                      the field's place fact `atis` as `{ state, letter, key, observedAt, text,
//                                             offAirAt }` (ADR 0189), null with no place
//   departureFieldOf(world, flightId, lookups)  the surface's field (surface-field.js: on the ground its end's or its
//                                             hold-short list's, airborne `departedFrom`; Q26), else the filed plan's
//                                             departure aerodrome when it is a directory field
//   destinationFieldOf(world, flightId, lookups)  the clearance's limit, else its destination, else the filed plan's
//                                             destination: the first that is a directory field (receivers.js `flow`)
// A field is a directory field when `lookups.towered` knows it (true or false; null is no field). Unknown is null.

const { surfaceDepartureField, filedDepartureField } = require('./facts/surface-field.js');
const { compareIds } = require('./requests.js');

/** @returns {string|null} the code assigned to a flight: by its clearance (3-9-3 a 1), with its flight following, or as it was made */
const codeOf = (flight) => flight.facts.clearance?.values?.code ?? flight.facts.vfrService?.values?.code ?? flight.beacon ?? null;

const own = (table, id) => (table && typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null);
const isField = (lookups, f) => typeof f === 'string' && f !== '' && lookups.towered(f) !== null && lookups.towered(f) !== undefined;

/** @returns {string|null} the id of the ACTIVE flight `code` is bound to, or null (see the head) */
function codeHeldBy(world, code, lookups) {
  if (typeof code !== 'string' || !code || lookups.isSharedCode(code) === true) return null;
  const holders = Object.values(world.flights).filter(f => f.life && f.life.state === 'ACTIVE'
    && codeOf(f) === code).map(f => f.id).sort(compareIds);
  return holders.length > 0 ? holders[0] : null;
}

/** @returns {'AUTO'|'REQUIRED'|null} the release switch of runway end `end` */
function releaseSwitchOf(world, end) {
  return own(world.places, end)?.facts?.releaseSwitch?.state ?? null;
}

/** @returns {'OPEN'|'CLOSED'|'SUSPENDED_WORKS'|'SUSPENDED_INSPECTION'|null} the status of the runway `end` belongs to */
function runwayStatusOf(world, end) {
  const runway = Object.values(world.places).find(p => p.placeKind === 'runway' && Array.isArray(p.values?.ends) && p.values.ends.includes(end));
  return runway?.facts?.runwayStatus?.state ?? null;
}

/** @returns {string|null} the field the flight departs or departed from (see the head) */
function departureFieldOf(world, flightId, lookups) {
  const f = own(world.flights, flightId);
  if (!f) return null;
  return surfaceDepartureField(f.facts.surface, lookups) ?? filedDepartureField(flightId, lookups);
}

/** @returns {string|null} the field the flight is bound for (see the head) */
function destinationFieldOf(world, flightId, lookups) {
  const f = own(world.flights, flightId);
  if (!f) return null;
  const v = f.facts.clearance?.values ?? {};
  return [v.limit, v.destination, lookups.filedPlan(flightId)?.destination].find(x => isField(lookups, x)) ?? null;
}

/** @returns {{ use: string, approach: string|null }|null} runway end `end`'s use (see the head) */
function runwayUseOf(world, end) {
  const fact = own(world.places, end)?.facts?.runwayUse;
  return fact ? { use: fact.state, approach: fact.values.approach ?? null } : null;
}

/** @returns {Array<{ end: string, use: string, approach: string|null }>} the ends of `ends` in use, in order */
function endsInUse(world, ends) {
  return ends.map(end => ({ end, ...runwayUseOf(world, end) })).filter(e => e.use !== undefined && e.use !== 'NONE');
}

/**
 * @returns {Array<{ runway: string, status: string }>} the runways all of whose ends are in `ends` (a field's) and whose
 *   status is not OPEN, in id order: the closures the ATIS names (7110.65 2-9-3)
 */
function runwaysNotOpen(world, ends) {
  return Object.values(world.places)
    .filter(p => p.placeKind === 'runway' && Array.isArray(p.values?.ends) && p.values.ends.length > 0 && p.values.ends.every(e => ends.includes(e)))
    .map(p => ({ runway: p.id, status: p.facts?.runwayStatus?.state ?? null }))
    .filter(r => r.status !== null && r.status !== 'OPEN')
    .sort((a, b) => a.runway.localeCompare(b.runway));
}

/** @returns {{ state, letter, key, observedAt, text, offAirAt }|null} field `field`'s ATIS (facts/place/atis.js) */
function atisOf(world, field) {
  const fact = own(world.places, field)?.facts?.atis;
  return fact ? { state: fact.state, ...fact.values } : null;
}

module.exports = { codeOf, codeHeldBy, releaseSwitchOf, runwayStatusOf, runwayUseOf, endsInUse, runwaysNotOpen, atisOf, departureFieldOf, destinationFieldOf };
