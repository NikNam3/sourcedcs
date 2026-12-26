'use strict';

// state/traffic-flights.json: where every aircraft of the traffic is, what it has flown over, for how long it has been lost in DCS,
// and for an arrival its field and the step of its landing (phase.js), so a restart goes on with it. Its strip is the flight store's
// (flight-world.json); `flightId` ties the two. Strict like the other state files (ADR 0095): bad JSON, an unknown or missing key or
// a value that is no place in the sky stops start-up naming the file. A missing file is no traffic.

const fs = require('fs');
const { writePath } = require('../state-paths');
const { checkShape, anyOf, arrayOf } = require('../persisted-shape');
const { FLYING, STEPS, isOut } = require('./phase.js');
const { LEGS } = require('../flight/approach-path.js');
const { writeAtomic } = require('../flight-runtime/store/atomic-write.js');

const VERSION = 1;
const NUMBERS = Object.freeze(['cruiseKt', 'lat', 'lon', 'levelFt', 'hdg', 'kt', 'course', 'groundKt', 'fuelKg', 'outsideS', 'stillS']);
const TEXTS = Object.freeze(['id', 'flightId', 'dcsType', 'paint']);
const AIRCRAFT = Object.freeze([...TEXTS, ...NUMBERS, 'entered', 'lostS', 'field', 'ground']);
/** What a file from before the arrivals does not have (docs/adr/0218). */
const BEFORE = Object.freeze({ field: null, step: FLYING, stillS: 0, ground: null });
const SPEED = Object.freeze(['version', 'keepKt', 'limitKt', 'limitMach', 'isMax']);
const ALTITUDE = Object.freeze(['version', 'keepFt', 'floorFt']);
const SHAPE = Object.freeze({ v: true, aircraft: arrayOf({ ...anyOf(...AIRCRAFT), flown: anyOf('version', 'behind', 'fix'),
  step: anyOf('name', 'end', 'forS'), ground: anyOf('field', 'spot', 'isIn'), approach: anyOf('version', 'end', 'start', 'fix', 'leg'),
  limited: { speed: anyOf(...SPEED), altitude: anyOf(...ALTITUDE) } }) });

/** flight/cleared-path.js's Flown, null before the first step. */
function flownProblem(flown) {
  if (flown === null) return null;
  if (typeof flown !== 'object') return 'flown is not what it has flown over';
  if (flown.version !== null && !Number.isInteger(flown.version)) return 'flown.version is not a version';
  if (!Array.isArray(flown.behind) || !flown.behind.every(n => typeof n === 'string' && n)) return 'flown.behind is not a list of names';
  return typeof flown.fix === 'boolean' ? null : 'flown.fix is not true or false';
}

/** flight/approach-path.js's Leg; no key while the aircraft is on no approach. */
function approachProblem(approach) {
  if (approach === undefined) return null;
  if (approach === null || typeof approach !== 'object') return 'approach is not the leg of one';
  if (approach.version !== null && !Number.isInteger(approach.version)) return 'approach.version is not a version';
  if (typeof approach.end !== 'string' || !LEGS.includes(approach.leg)) return 'approach has no runway end or no known leg';
  return [approach.start, approach.fix].every(v => v === null || typeof v === 'string') ? null : 'approach.start or approach.fix is not a name or null';
}

/** limits.js's Limited; no key before its first look, and none for a fact the strip does not have. */
function limitedProblem(limited) {
  if (limited === undefined) return null;
  if (limited === null || typeof limited !== 'object') return 'limited is not what its pilot is unable to do';
  const isNumberOrNull = (v) => v === null || Number.isFinite(v);
  for (const [key, keys] of [['speed', SPEED], ['altitude', ALTITUDE]]) {
    const it = limited[key];
    if (it !== undefined && !(it !== null && typeof it === 'object' && keys.every(k => (k === 'isMax' ? typeof it[k] === 'boolean' : isNumberOrNull(it[k]))))) return `limited.${key} is not a limit`;
  }
  return null;
}

/** phase.js's Step. */
function stepProblem(step) {
  if (step === null || typeof step !== 'object' || !STEPS.includes(step.name)) return 'step is not one of its steps';
  if (!Number.isFinite(step.forS)) return 'step.forS is not a number';
  return (step.name === 'FLYING' || isOut(step) ? step.end === null : typeof step.end === 'string') ? null : 'step.end is not the runway end of the step';
}

/** taxiing.js's: the parking place it comes from or goes to; one that is to take off has it. */
function groundProblem({ ground, step }) {
  if (ground === null) return isOut(step) ? 'ground is not its parking place' : null;
  const isPlace = typeof ground === 'object' && typeof ground.field === 'string' && ground.field && Number.isInteger(ground.spot) && typeof ground.isIn === 'boolean';
  return isPlace ? null : 'ground is not a parking place';
}

function aircraftProblem(ac) {
  if (ac === null || typeof ac !== 'object') return 'not an aircraft';
  const text = TEXTS.find(k => typeof ac[k] !== 'string' || !ac[k]);
  if (text) return `${text} is not text`;
  const number = NUMBERS.find(k => !Number.isFinite(ac[k]));
  if (number) return `${number} is not a number`;
  if (typeof ac.entered !== 'boolean') return 'entered is not true or false';
  if (ac.lostS !== null && !Number.isFinite(ac.lostS)) return 'lostS is not a number or null';
  if (ac.field !== null && (typeof ac.field !== 'string' || !ac.field)) return 'field is not a field or null';
  return stepProblem(ac.step) ?? groundProblem(ac) ?? flownProblem(ac.flown) ?? approachProblem(ac.approach) ?? limitedProblem(ac.limited);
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
    const aircraft = json.aircraft.map(ac => (ac !== null && typeof ac === 'object' ? { ...BEFORE, ...ac } : ac));
    aircraft.forEach((ac, i) => { const p = aircraftProblem(ac); if (p) throw bad(`aircraft[${i}]: ${p}`); });
    return aircraft;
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
