'use strict';

// state/traffic-flights.json: where every simulated aircraft is, so a restart goes on with it. Its strip is the flight
// store's (flight-world.json); `flightId` ties the two. Strict like the other state files (ADR 0095): bad JSON, an unknown or
// missing key or a value that is no place in the sky stops start-up naming the file. A missing file is no traffic.

const fs = require('fs');
const { writePath } = require('../state-paths');
const { checkShape, anyOf, arrayOf } = require('../persisted-shape');
const { writeAtomic } = require('../flight-runtime/store/atomic-write.js');

const VERSION = 1;
const NUMBERS = Object.freeze(['cruiseKt', 'lat', 'lon', 'levelFt', 'hdg', 'kt', 'outsideS']);
const AIRCRAFT = Object.freeze(['id', 'flightId', 'entered', ...NUMBERS]);
const SHAPE = Object.freeze({ v: true, aircraft: arrayOf(anyOf(...AIRCRAFT)) });

function aircraftProblem(ac) {
  if (ac === null || typeof ac !== 'object') return 'not an aircraft';
  const text = ['id', 'flightId'].find(k => typeof ac[k] !== 'string' || !ac[k]);
  if (text) return `${text} is not text`;
  const number = NUMBERS.find(k => !Number.isFinite(ac[k]));
  if (number) return `${number} is not a number`;
  return typeof ac.entered === 'boolean' ? null : 'entered is not true or false';
}

/** @param {{ env: object, log: { error } }} d */
function createFleetFile({ env, log }) {
  const file = writePath('traffic-flights.json', undefined, env);
  const bad = (reason) => new Error(`[traffic] ${file}: ${reason}`);
  const bodyOf = (aircraft) => JSON.stringify({ v: VERSION, aircraft });
  let written = bodyOf([]); // no file is no traffic: none is written for it

  /** @returns {object[]} the aircraft as last written */
  function read() {
    if (!fs.existsSync(file)) return [];
    written = null;
    let json;
    try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw bad(`unreadable: ${e.message}`); }
    if (json === null || typeof json !== 'object' || json.v !== VERSION || !Array.isArray(json.aircraft)) throw bad(`not version ${VERSION} of the traffic's aircraft`);
    checkShape(json, SHAPE, { unknownKey: (at) => bad(`unknown key ${at}`), arrayWhereObject: (at) => bad(`a list at ${at}`) });
    json.aircraft.forEach((ac, i) => { const p = aircraftProblem(ac); if (p) throw bad(`aircraft[${i}]: ${p}`); });
    return json.aircraft;
  }

  /** Writes them, unless the file holds them already. A failed write is logged and tried again with the next one. */
  function write(aircraft) {
    const body = bodyOf(aircraft);
    if (body === written) return;
    try {
      writeAtomic(file, body);
      written = body;
    } catch (e) {
      log.error('traffic not saved', { file, error: e.message });
    }
  }

  return { read, write };
}

module.exports = { createFleetFile };
