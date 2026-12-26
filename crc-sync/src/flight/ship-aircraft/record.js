'use strict';

// A ship aircraft: one aircraft at one ship, the record beside the flight record that keeps what only the ship needs (carrier
// design §9, "One flight record, and one ship aircraft for each aircraft"; ADR 0220). Pure.
//   ShipAircraft = { kind: 'shipAircraft', id: 'sa<n>', ship, side, type, unit, flightId, life, facts }
//     ship      the ship's id; never changes
//     side      its side number as text ("405"), or null while nobody has said it
//     type      its aircraft type, or null
//     unit      its DCS unit's id, or null while no player or tanker sits in it
//     flightId  the flight it flies as, or null (a jet on deck may have none yet)
// Callsign, track, controller, frequency and altitude are the flight's and are read from there (reads.js), never kept here. The
// three that may change are its link, `{ side, unit, flightId }`.

const LINK_KEYS = Object.freeze(['side', 'unit', 'flightId']);
const KEYS = Object.freeze(['kind', 'id', 'ship', 'type', ...LINK_KEYS, 'life', 'facts']);

const isText = (x) => typeof x === 'string' && x.length > 0;
const isTextOrNull = (x) => x === null || isText(x);
const isUnit = (x) => x === null || (Number.isSafeInteger(x) && x > 0);

/** @returns {{ side, unit, flightId }} */
const linkOf = (aircraft) => Object.fromEntries(LINK_KEYS.map(k => [k, aircraft[k]]));

/** Why these are not a ship aircraft's own values, or null. */
function valuesProblem({ ship, side, type, unit, flightId }) {
  if (!isText(ship)) return 'ship is a ship\'s id';
  if (!isTextOrNull(side)) return 'side is text or null';
  if (!isTextOrNull(type)) return 'type is text or null';
  if (!isUnit(unit)) return 'unit is a DCS unit\'s id or null';
  return isTextOrNull(flightId) ? null : 'flightId is a flight\'s id or null';
}

module.exports = { KEYS, LINK_KEYS, linkOf, valuesProblem };
