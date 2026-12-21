'use strict';

// The field a flight on the ground is at, and the one field rule of a surface entry (STATE-MODEL-PLAN-S2 S11;
// questions.md Q4 rule 2; handoff finding 1; mid review R1 I2, M7c).
// groundFieldOf: the field of its surface runway end; else the one field of its hold-short list (TAXIING, and a
// HOLDING_SHORT reached by the world); else its filed plan's departure aerodrome when that is a directory field (a
// PARKED flight, or one taxiing with no list; Q26, world-reads.js departureFieldOf). A flight taxiing in from a landing with neither is at a field nobody knows: the
// departure field is not it, so the answer is null (never a guess, ADR 0172 §6). Not on the ground: null.
// otherFieldProblem: a flight on the ground at a known field takes no entry naming another field: a runway end (luaw,
// takeoff, holdShort), an end of taxi's hold-short list, or the field the entry carries (`field`, the grammar's or a
// typed `@field`). It cannot be lined up on, cleared off, or held short of another airport's runway than the one it is
// at (3-9-4, 3-9-10, 3-7-2). land and continue are airborne kinds: an arrival may be cleared to another field's runway
// (a divert, S11), so nothing here binds them. writer-rules.js (the writer field), facts/surface.js (the transition)
// and grammar/runway-token.js (the field of a bare runway token) ask the same question, so the rule is stated once.

const { GROUND } = require('./surface-values.js');

const known = (x) => typeof x === 'string' && x !== '';

/** The known fields `ends` name, each once. */
function fieldsOfEnds(ends, lookups) {
  return [...new Set(ends.filter(known).map(e => lookups.fieldOf(e)).filter(known))];
}

/** The field the surface itself says a flight on the ground is at (its end's, else its hold-short list's one), or null. */
function surfaceGroundField(surface, lookups) {
  if (!surface || !GROUND.includes(surface.state)) return null;
  const v = surface.values;
  if (known(v.runwayEnd)) {
    const own = lookups.fieldOf(v.runwayEnd);
    if (known(own)) return own;
  }
  const listed = fieldsOfEnds(Array.isArray(v.holdShort) ? v.holdShort : [], lookups);
  return listed.length === 1 ? listed[0] : null;
}

/**
 * The filed plan's departure aerodrome when it is a directory field (`lookups.towered` knows it), else null: the plan
 * half of the departure field (questions.md Q26; world-reads.js departureFieldOf).
 */
function filedDepartureField(flightId, lookups) {
  const dep = lookups.filedPlan(flightId)?.departure;
  const towered = known(dep) ? lookups.towered(dep) : null;
  return towered === null || towered === undefined ? null : dep;
}

/**
 * The departure aerodrome as filed, whether a directory field or not (a satellite no file names, ZZZZ), else null: what
 * decides "towered" for a filed flight before the Position's own field does (ADR 0191 §4: approach's satellite pickup).
 */
function filedDeparture(flightId, lookups) {
  const dep = lookups.filedPlan(flightId)?.departure;
  return known(dep) ? dep : null;
}

/** groundFieldOf over the flight's surface fact (see the head). */
function groundField(surface, flightId, lookups) {
  if (!surface || !GROUND.includes(surface.state)) return null;
  const own = surfaceGroundField(surface, lookups);
  if (own !== null) return own;
  return surface.values.afterLanding === true ? null : filedDepartureField(flightId, lookups);
}

/**
 * @param {object} world
 * @param {string} flightId
 * @param {object} lookups
 * @returns {string|null} the field the flight on the ground is at (see the head), or null
 */
function groundFieldOf(world, flightId, lookups) {
  const flight = world && world.flights && typeof flightId === 'string' && Object.hasOwn(world.flights, flightId)
    ? world.flights[flightId] : null;
  return groundField(flight && flight.facts ? flight.facts.surface : null, flightId, lookups);
}

/** The fields `args` name: its runwayEnd's, its hold-short ends', its field; unknown ends name none. */
function namedFields(args, lookups) {
  const fields = fieldsOfEnds([args.runwayEnd, ...(Array.isArray(args.holdShort) ? args.holdShort : [])], lookups);
  if (known(args.field) && !fields.includes(args.field)) fields.push(args.field);
  return fields;
}

/**
 * @param {{ state, values }|null|undefined} surface the flight's surface fact
 * @param {string} flightId the flight (its departure field answers for a parked one)
 * @param {object} args the entry's args
 * @param {object} lookups
 * @returns {string|null} why the entry names another field than the one the flight is on, or null
 */
function otherFieldProblem(surface, flightId, args, lookups) {
  const own = groundField(surface, flightId, lookups);
  if (own === null) return null;
  const other = namedFields(args ?? {}, lookups).find(f => f !== own);
  return other === undefined ? null : `on the ground at ${own}, not ${other} (S11)`;
}

/**
 * @param {{ state, values }|null|undefined} surface the flight's surface fact
 * @param {object} lookups
 * @returns {string|null} the field the surface says the flight departs or departed from: on the ground its end's or its
 *          hold-short list's (surfaceGroundField), airborne `departedFrom`
 */
function surfaceDepartureField(surface, lookups) {
  if (!surface) return null;
  if (GROUND.includes(surface.state)) return surfaceGroundField(surface, lookups);
  const v = surface.values;
  return known(v.departedFrom) ? v.departedFrom : null;
}

module.exports = { filedDeparture, groundFieldOf, groundField, otherFieldProblem, surfaceDepartureField, filedDepartureField };
