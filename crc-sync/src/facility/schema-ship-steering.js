'use strict';

// A ship's `steering` in a facility file (optional; docs/adr/0224): what crc-sync must know to sail her and her escorts. Without it
// she is measured only. Pure; schema-ships.js calls it. Degrees true, nautical miles.
//
//   "steering": {
//     "orders": false,                                    true: DCS is told. false: everything is worked out and shown, nothing is ordered
//     "middle": { "lat": 35.04, "lon": 34.82 },           where she laps with nothing to do
//     "southLat": 34.45,                                  a border for the ship alone, or null
//     "escorts": { "DDG1": "<DCS unit name>", ... },      by the short name the controllers use; {}: she sails alone
//     "formations": { "OPS": { "DDG1": [325, 5.9], ... }, ... },    bearing right of the course for flying and NM, for every
//                                                         escort. The first one is the usual one
//     "planeGuard": [165, 0.55] }                         right of her own heading, for whoever guards
//
// Her sea is what her `area` names in `within`, so `steering` needs an `area`. An order moves a whole DCS group: a ship that shares
// hers with another is never ordered (flight-runtime/ships/steering/dcs-ship-lua.js), whatever is written here.

const { NAME, bearingOk, stationProblem } = require('../flight/ship/formations.js');

const KEYS = Object.freeze(['orders', 'middle', 'southLat', 'escorts', 'formations', 'planeGuard']);

const UNIT_NAME = /^[^\p{Cc}]+$/u; // it goes into the Lua as one line

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isLat = (v) => Number.isFinite(v) && Math.abs(v) <= 90;

function checkEscorts(at, escorts) {
  if (!isPlainObject(escorts)) return `${at}: must be an object by the escort's short name`;
  const odd = Object.keys(escorts).find(id => !NAME.test(id));
  if (odd !== undefined) return `${at}: ${JSON.stringify(odd)} is not a short name: up to 12 upper-case letters, digits, _ and -`;
  const units = Object.values(escorts);
  if (!units.every(u => typeof u === 'string' && UNIT_NAME.test(u))) return `${at}: every value must be a DCS unit name`;
  return new Set(units).size === units.length ? null : `${at}: one DCS unit is named twice`;
}

function checkFormations(at, formations, escorts) {
  if (!isPlainObject(formations) || !Object.keys(formations).length) return `${at}: must be a non-empty object by name`;
  for (const [name, stations] of Object.entries(formations)) {
    if (!NAME.test(name)) return `${at}: ${JSON.stringify(name)} is not a formation's name: up to 12 upper-case letters, digits, _ and -`;
    if (!isPlainObject(stations) || Object.keys(stations).sort().join() !== Object.keys(escorts).sort().join()) return `${at}.${name}: must place every escort, and nobody else`;
    const problem = stationProblem(stations);
    if (problem) return `${at}.${name}: ${problem}`;
  }
  return null;
}

/** @returns {string|null} the first problem of `steering`, or null (also without one) */
function checkSteering(at, steering, area) {
  if (steering === undefined) return null;
  if (!isPlainObject(steering)) return `${at}: must be { ${KEYS.join(', ')} }`;
  const wrong = Object.keys(steering).find(k => !KEYS.includes(k)) ?? KEYS.find(k => !Object.hasOwn(steering, k));
  if (wrong) return `${at}: carries exactly { ${KEYS.join(', ')} }, not so ${wrong}`;
  if (area === undefined) return `${at}: needs the ship's area, whose \`within\` is her sea`;
  const { orders, middle, southLat, escorts, formations, planeGuard } = steering;
  if (typeof orders !== 'boolean') return `${at}.orders: must be true or false`;
  if (!isPlainObject(middle) || !isLat(middle.lat) || !Number.isFinite(middle.lon)) return `${at}.middle: must be { lat, lon }`;
  if (southLat !== null && !isLat(southLat)) return `${at}.southLat: must be a latitude or null`;
  if (!Array.isArray(planeGuard) || planeGuard.length !== 2 || !bearingOk(planeGuard[0]) || !(planeGuard[1] >= 0.5 && planeGuard[1] <= 5)) return `${at}.planeGuard: must be [bearing, 0.5 to 5 NM]`;
  return checkEscorts(`${at}.escorts`, escorts) ?? checkFormations(`${at}.formations`, formations, escorts);
}

module.exports = { checkSteering };
