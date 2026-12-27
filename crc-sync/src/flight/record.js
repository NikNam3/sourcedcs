'use strict';

// The records the facts live on (docs/wip/DES-STATE-MODEL.md §5.1, §5.9, §5.10; STATE-MODEL-PLAN-S1 Task 1):
//   Flight = { kind: 'flight', id, callsign, aircraft: { type, wake, equipment, military }, beacon, bindings,
//              planRef, life: { state: 'ACTIVE'|'ENDED', reason?, lead? }, facts: { [name]: Fact } }
//   Place  = { kind: 'place', id, placeKind: 'field'|'runway'|'runwayEnd'|'ship'|'airspace', binding, position,
//              values (a runway: `ends`), facts: { [name]: Fact } }
//   ShipAircraft = ship-aircraft/record.js: one aircraft at one ship, beside the flight it flies as
//   Fact   = { state, values, version }, version 0 when made.
// A flight carries every registered flight fact; a place carries the place facts it was made with. A flight's id is
// its own: every link to the world (radar track, DCS unit, SRS voice unit, DCS group) is an optional binding (§5.9).
// Bad arguments here are programming errors and throw; the engine refuses a bad entry before it makes a record.
//
// The last argument of every function replaces the fact registries `{ flight, place }` (the tests' throwaway facts).

const { initialOf } = require('./fact-kit.js');
const { REGISTRY, PLACE_KINDS, placeValuesProblem, placeFactProblem } = require('./record-shape.js');
const { writeRecord, readRecord } = require('./record-io.js');
const { valuesProblem } = require('./ship-aircraft/record.js');

const fresh = (next) => ({ state: next.state, values: next.values, version: 0 });

/** @throws unless `x` is a non-empty string */
function needId(what, x) {
  if (typeof x !== 'string' || !x) throw new Error(`${what}: id must be a non-empty string`);
}

/** Initial facts for `names` from `mods`, `init[name]` the arguments of each initial (rules gets its own). */
function initialFacts(what, mods, names, init) {
  for (const n of Object.keys(init)) if (!names.includes(n)) throw new Error(`${what}: init names ${n}, which is not one of its facts`);
  const facts = {};
  for (const n of names) {
    if (!Object.hasOwn(mods, n)) throw new Error(`${what}: unknown fact ${n}`);
    try {
      facts[n] = fresh(initialOf(mods[n], init[n]));
    } catch (e) {
      throw new Error(`${what}: ${e.message}`);
    }
  }
  return facts;
}

/**
 * A new flight record, every registered flight fact at its initial state, version 0.
 * @param {{ id: string, callsign: string, aircraft?: object, beacon?: string|null, rules: string,
 *           planRef?: string|null, init?: Record<string, object> }} spec `rules` is required (no default, DES §5.2
 *        rules) and is the argument of the rules fact's initial; `init[fact]` is the argument of any other fact's
 *        initial (surface `{ airborne }`, control `{ holder }`)
 * @returns {object} Flight
 */
function newFlight(spec, registry = REGISTRY) {
  const { id, callsign, aircraft = {}, beacon = null, rules, planRef = null, init = {} } = spec;
  needId('newFlight', id);
  if (typeof rules !== 'string' || !rules) throw new Error(`newFlight ${id}: rules is required`);
  if (typeof callsign !== 'string' || !callsign) throw new Error(`newFlight ${id}: callsign is required`);
  const mods = registry.flight;
  const args = { ...init };
  if (Object.hasOwn(mods, 'rules')) args.rules = { ...init.rules, rules };
  return {
    kind: 'flight', id, callsign,
    aircraft: { type: aircraft.type ?? null, wake: aircraft.wake ?? null, equipment: aircraft.equipment ?? null,
      military: aircraft.military === true },
    beacon, bindings: {}, planRef, life: { state: 'ACTIVE' },
    facts: initialFacts(`newFlight ${id}`, mods, Object.keys(mods), args),
  };
}

/**
 * A new place record (field, runway end, ship, airspace) carrying the named place facts at initial, version 0.
 * @param {{ id: string, placeKind: string, binding?: object|null, position?: object|null, values?: object,
 *           facts: string[], init?: Record<string, object> }} spec
 * @returns {object} Place
 */
function newPlace(spec, registry = REGISTRY) {
  const { id, placeKind, binding = null, position = null, values = {}, facts = [], init = {} } = spec;
  needId('newPlace', id);
  if (!PLACE_KINDS.includes(placeKind)) throw new Error(`newPlace ${id}: unknown placeKind ${placeKind}`);
  const problem = placeValuesProblem(placeKind, values)
    ?? facts.map(n => (Object.hasOwn(registry.place, n) ? placeFactProblem(placeKind, n, registry.place[n]) : null)).find(Boolean);
  if (problem) throw new Error(`newPlace ${id}: ${problem}`);
  return { kind: 'place', id, placeKind, binding, position, values,
    facts: initialFacts(`newPlace ${id}`, registry.place, facts, init) };
}

/**
 * A new ship aircraft, every registered fact of its kind at its initial, version 0.
 * @param {{ id: string, ship: string, side?: string|null, type?: string|null, unit?: number|null, flightId?: string|null,
 *           init?: Record<string, object> }} spec
 * @returns {object} ShipAircraft
 */
function newShipAircraft(spec, registry = REGISTRY) {
  const { id, ship, side = null, type = null, unit = null, flightId = null, init = {} } = spec;
  needId('newShipAircraft', id);
  const problem = valuesProblem({ ship, side, type, unit, flightId });
  if (problem) throw new Error(`newShipAircraft ${id}: ${problem}`);
  const mods = registry.shipAircraft;
  return { kind: 'shipAircraft', id, ship, side, type, unit, flightId, life: { state: 'ACTIVE' },
    facts: initialFacts(`newShipAircraft ${id}`, mods, Object.keys(mods), init) };
}

module.exports = { newFlight, newPlace, newShipAircraft, writeRecord, readRecord };
