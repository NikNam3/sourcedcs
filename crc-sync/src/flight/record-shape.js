'use strict';

// The keys a record may carry, on disk and in memory (docs/wip/DES-STATE-MODEL.md §5.1, §5.9, §5.10), and the default
// fact registries. record.js makes records with them, record-io.js reads and writes them; an unknown key is an error.

const { FLIGHT_FACTS, PLACE_FACTS, SHIP_AIRCRAFT_FACTS } = require('./facts/index.js');
const { KEYS: SHIP_AIRCRAFT_KEYS } = require('./ship-aircraft/record.js');

/** The facts a record of each kind may carry, by the record's `kind`. */
const REGISTRY = Object.freeze({ flight: FLIGHT_FACTS, place: PLACE_FACTS, shipAircraft: SHIP_AIRCRAFT_FACTS });
const FLIGHT_KEYS = Object.freeze(['kind', 'id', 'callsign', 'aircraft', 'beacon', 'bindings', 'planRef', 'life', 'facts']);
const PLACE_KEYS = Object.freeze(['kind', 'id', 'placeKind', 'binding', 'position', 'values', 'facts']);
const AIRCRAFT_KEYS = Object.freeze(['type', 'wake', 'equipment', 'military']);
const BINDING_KEYS = Object.freeze(['track', 'byHand', 'unit', 'voiceUnit', 'group']);
const isBindingId = (x) => (typeof x === 'string' && x.length > 0) || Number.isFinite(x);

/**
 * Why `bindings` is not a flight's bindings (S5), or null: each key one of BINDING_KEYS, each an id but `byHand`, which
 * is only `true` and only beside `track` (a controller's flight-bind, kept across a restart: world-feed/bindings.js).
 */
function bindingsProblem(bindings) {
  for (const [k, v] of Object.entries(bindings)) {
    if (!BINDING_KEYS.includes(k)) return `unknown binding ${k}`;
    if (k === 'byHand' ? v !== true : !isBindingId(v)) return k === 'byHand' ? 'byHand is only true' : `${k} is not an id`;
  }
  return Object.hasOwn(bindings, 'byHand') && !Object.hasOwn(bindings, 'track') ? 'byHand without a track' : null;
}
const LIFE_KEYS = Object.freeze(['state', 'reason', 'lead']);
const LIFE_STATES = Object.freeze(['ACTIVE', 'ENDED']);
// `ship` is a ship and `catapult` one of hers, `values.ship` whose (facility/schema-ships.js).
// `runway` is one physical runway, `values.ends` its runway ends (questions.md Q22: status belongs to the pavement).
const PLACE_KINDS = Object.freeze(['field', 'runway', 'runwayEnd', 'ship', 'catapult']);
/** A fact on disk: `v` its module's persist.version when written, then the Fact. */
const STORED_FACT_KEYS = Object.freeze(['v', 'state', 'values', 'version']);

/** Why place fact `mod` may not sit on a place of `placeKind` (its module's placeKinds), or null. */
function placeFactProblem(placeKind, name, mod) {
  return !mod.placeKinds || mod.placeKinds.includes(placeKind) ? null : `place fact ${name} is not for a ${placeKind} (${mod.placeKinds.join(', ')})`;
}

/** Why a place's `values` do not fit its kind, or null (a runway names its ends). */
function placeValuesProblem(placeKind, values) {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return 'values is not an object';
  if (placeKind !== 'runway') return null;
  const { ends } = values;
  if (!Array.isArray(ends) || ends.length === 0 || !ends.every(e => typeof e === 'string' && e)) {
    return 'a runway needs values.ends, a non-empty list of runway ends';
  }
  return null;
}

module.exports = { placeValuesProblem, placeFactProblem, REGISTRY, FLIGHT_KEYS, PLACE_KEYS, SHIP_AIRCRAFT_KEYS, AIRCRAFT_KEYS, BINDING_KEYS, bindingsProblem, LIFE_KEYS, LIFE_STATES, PLACE_KINDS,
  STORED_FACT_KEYS };
