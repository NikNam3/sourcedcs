'use strict';

// The traffic's settings (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5): how many flights, where, and what
// they are drawn from. A tuning file: the shipped config/traffic.json, a copy in state/ layered over it key by key. Read at
// start-up; a value that cannot be flown stops it naming the key.

const { readShipped, readLayer } = require('../tuning-file');
const { readPath } = require('../state-paths');
const { STARTS } = require('../flight/facts/lateral-args.js');
const { isDesignatorShape } = require('../aircraft/aircraft-data');

const NAME = 'traffic.json';
const PREFIX_RE = /^[A-Z]{2,4}$/;
const PAINTED_RE = /^[A-Z]{2,5}$/; // or a fighter's name, VIPER
const TYPE_KEYS = Object.freeze(['type', 'dcsType', 'fuelKg', 'cruiseKt', 'minFl', 'maxFl', 'paints', 'limits', 'approach', 'size', 'lastChance']);
const SIZE_KEYS = Object.freeze(['lengthM', 'spanM']);
const LIMIT_KEYS = Object.freeze(['minKt', 'maxKt', 'maxMach']);
const APPROACH_KEYS = Object.freeze(['start', 'arcKt', 'finalKt', 'releaseNm', 'releaseMaxKt', 'lastReleaseNm', 'decideNm']);
const DCS_NAME_RE = /^[\w .,'()+-]{1,60}$/; // a type, a paint: the name of a folder
const GROUP_RE = /^[A-Za-z][A-Za-z0-9]{1,11}$/;

const isWithin = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
const isLevel = (v) => Number.isInteger(v) && isWithin(v, 200, 450);
const isFull = (list) => Array.isArray(list) && list.length > 0;
const isPrefixes = (list) => isFull(list) && list.every(p => PREFIX_RE.test(p));

const isDcsName = (v) => typeof v === 'string' && DCS_NAME_RE.test(v);
const isPaints = (v) => v !== null && typeof v === 'object' && Object.keys(v).length > 0
  && Object.entries(v).every(([prefix, paint]) => PAINTED_RE.test(prefix) && isDcsName(paint));

/**
 * How it flies an approach (docs/adr/0216): its usual start, its indicated speeds on the arc and on final. And how it lands: DCS
 * takes it over from `releaseNm` to `lastReleaseNm` before the threshold, not faster over the ground than `releaseMaxKt`; at
 * `decideNm` its pilot looks for a landing clearance and a free runway.
 */
const isApproach = (v) => v !== null && typeof v === 'object' && Object.keys(v).every(k => APPROACH_KEYS.includes(k)) && STARTS.includes(v.start)
  && isWithin(v.arcKt, 120, 250) && isWithin(v.finalKt, 100, v.arcKt) && isWithin(v.releaseMaxKt, v.finalKt, 250)
  && isWithin(v.decideNm, 1.2, 10) && v.decideNm < v.lastReleaseNm && v.lastReleaseNm < v.releaseNm && v.releaseNm <= 10;

/** What its pilot takes of an assigned speed (traffic/limits.js), indicated. */
const isLimits = (v) => v !== null && typeof v === 'object' && Object.keys(v).every(k => LIMIT_KEYS.includes(k))
  && isWithin(v.minKt, 100, 200) && isWithin(v.maxKt, 220, 600) && isWithin(v.maxMach, 0.4, 0.95);

/** How long and wide it is, for its parking place and its nose on a taxiway (docs/adr/0221). */
const isSize = (v) => v !== null && typeof v === 'object' && Object.keys(v).every(k => SIZE_KEYS.includes(k)) && isWithin(v.lengthM, 5, 90) && isWithin(v.spanM, 5, 90);

const ICAO_RE = /^[A-Z]{4}$/;
/** Who takes off from a field (traffic/departures-spawner.js): how many an hour, how many on the ground at once, which types, where they fly. */
const isDepartures = (v) => v !== null && typeof v === 'object' && Object.keys(v).every(k => ['field', 'perHour', 'most', 'types', 'to'].includes(k))
  && typeof v.field === 'string' && Number.isInteger(v.perHour) && isWithin(v.perHour, 0, 12) && Number.isInteger(v.most) && isWithin(v.most, 1, 6) && isFull(v.types)
  && isFull(v.to) && v.to.every(icao => ICAO_RE.test(icao));

/** Where an overflight may be bound for (draw-destination.js): airports by ICAO code, each [lat, lon]. */
const isPlaces = (v) => v !== null && typeof v === 'object' && Object.keys(v).length > 0
  && Object.entries(v).every(([icao, at]) => ICAO_RE.test(icao) && Array.isArray(at) && at.length === 2 && isWithin(at[0], -90, 90) && isWithin(at[1], -180, 180));
const isDestinations = (v) => v !== null && typeof v === 'object' && Object.keys(v).sort().join() === 'civil,military' && isPlaces(v.civil) && isPlaces(v.military);

/** Who lands at a field (traffic/arrivals-spawner.js): how many an hour, how many on their way at once, which types. */
const isArrivals = (v) => v !== null && typeof v === 'object' && Object.keys(v).every(k => ['field', 'perHour', 'most', 'types'].includes(k))
  && typeof v.field === 'string' && Number.isInteger(v.perHour) && isWithin(v.perHour, 0, 12) && Number.isInteger(v.most) && isWithin(v.most, 1, 6) && isFull(v.types);

function isType(t) {
  return t !== null && typeof t === 'object' && Object.keys(t).every(k => TYPE_KEYS.includes(k)) && isDesignatorShape(t.type)
    && isWithin(t.cruiseKt, 200, 550) && isLevel(t.minFl) && isLevel(t.maxFl) && t.maxFl - t.minFl >= 20
    && isDcsName(t.dcsType) && isWithin(t.fuelKg, 1000, 300000) && isPaints(t.paints) && isLimits(t.limits)
    && (t.approach === undefined || isApproach(t.approach)) && (t.size === undefined || isSize(t.size)) && (t.lastChance === undefined || (t.lastChance === true && t.size !== undefined));
}
const isTypes = (list) => isFull(list) && list.every(isType);

const TYPE = 'a list of { type, dcsType, fuelKg 1000-300000, cruiseKt 200-550, minFl, maxFl, paints, limits }, levels 200 to 450 and 20 or more apart, '
  + 'paints the DCS paint by callsign letters, limits { minKt 100-200, maxKt 220-600, maxMach 0.4-0.95 }, and for a type that flies approaches approach { start HI or LO, arcKt 120-250, finalKt from 100 to arcKt, '
  + 'releaseMaxKt from finalKt to 250, decideNm, lastReleaseNm and releaseNm from 1.2 to 10, each farther out than the one before }, and for one that is moved on the ground size { lengthM, spanM } 5 to 90, and with one lastChance true for a fighter, which waits for the runway in the last chance';

const CHECKS = Object.freeze({
  flights: [(v) => Number.isInteger(v) && isWithin(v, 0, 50), 'a whole number from 0 to 50'],
  inside: [(v) => typeof v === 'string' && v !== '', 'a Facility id'],
  dcsGroups: [(v) => v === null || (typeof v === 'string' && GROUP_RE.test(v)), 'null, or 2 to 12 letters and digits, a letter first'],
  militaryShare: [(v) => isWithin(v, 0, 1), 'a number from 0 to 1'],
  destinations: [isDestinations, '{ civil, military }, each airports by ICAO code as [lat, lon]'],
  airlines: [isPrefixes, 'a list of 2 to 4 capital letters each'],
  militaryCallsigns: [isPrefixes, 'a list of 2 to 4 capital letters each'],
  // 20 flight levels apart there is one of either direction
  civilTypes: [isTypes, TYPE],
  militaryTypes: [isTypes, TYPE],
  // never drawn as an overflight (draw-flight.js), so `militaryCallsigns` need not have their callsigns
  arrivals: [(v) => Array.isArray(v) && v.every(isArrivals) && new Set(v.map(a => a.field)).size === v.length,
    'a list of { field, each once, perHour a whole number from 0 to 12, most from 1 to 6, types a list of ICAO designators }'],
  departures: [(v) => Array.isArray(v) && v.every(isDepartures) && new Set(v.map(a => a.field)).size === v.length,
    'a list of { field, each once, perHour a whole number from 0 to 12, most from 1 to 6, types a list of ICAO designators, to a list of ICAO codes }'],
  arrivalTypes: [(v) => isTypes(v) && v.every(t => t.approach), `${TYPE}, which each of these has`],
});

/** Every callsign needs a type it flies, and every paint a callsign it belongs to. */
function pairsProblem(prefixes, types) {
  const flown = new Set(types.flatMap(t => Object.keys(t.paints)));
  const idle = prefixes.find(p => !flown.has(p));
  if (idle) return `no type has a paint for ${idle}`;
  const stray = [...flown].find(p => !prefixes.includes(p));
  return stray ? `a paint for ${stray}, which is no callsign of the list` : null;
}

/** Every field of `arrivals` that is switched on is one we have, and every type it names is one that flies approaches. */
function arrivalsProblem({ arrivals, civilTypes, militaryTypes, arrivalTypes }, fieldIds) {
  const lands = [...civilTypes, ...militaryTypes, ...arrivalTypes].filter(t => t.approach).map(t => t.type);
  for (const { field, perHour, types } of arrivals) {
    if (perHour > 0 && !fieldIds.includes(field)) return `no facility file has the field ${field}`;
    const other = types.find(t => !lands.includes(t));
    if (other) return `${field}: ${other} is no type with an approach`;
  }
  return null;
}

/** The same for `departures`: a type that parks has a size. */
function departuresProblem({ departures, civilTypes, militaryTypes, arrivalTypes }, fieldIds) {
  const parks = [...civilTypes, ...militaryTypes, ...arrivalTypes].filter(t => t.size).map(t => t.type);
  for (const { field, perHour, types } of departures) {
    if (perHour > 0 && !fieldIds.includes(field)) return `no facility file has the field ${field}`;
    const other = types.find(t => !parks.includes(t));
    if (other) return `${field}: ${other} is no type with a size`;
  }
  return null;
}

/**
 * @param {{ env: object, facilityIds: string[], fieldIds?: string[] }} d
 * @returns {{ flights: number, inside: string, dcsGroups: string|null, militaryShare: number, airlines: string[], militaryCallsigns: string[],
 *   civilTypes: object[], militaryTypes: object[], arrivalTypes: object[],
 *   arrivals: Array<{ field: string, perHour: number, most: number, types: string[] }>,
 *   departures: Array<{ field: string, perHour: number, most: number, types: string[], to: string[] }> }}
 */
function loadTrafficSettings({ env, facilityIds, fieldIds = [] }) {
  const shipped = readShipped(NAME);
  const settings = { ...shipped, ...(readLayer(NAME, readPath(NAME, undefined, env), shipped) ?? {}) };
  for (const [key, [fits, what]] of Object.entries(CHECKS)) {
    if (!fits(settings[key])) throw new Error(`[tuning] ${NAME}: ${key} must be ${what}`);
  }
  for (const [callsigns, types] of [['airlines', 'civilTypes'], ['militaryCallsigns', 'militaryTypes']]) {
    const problem = pairsProblem(settings[callsigns], settings[types]);
    if (problem) throw new Error(`[tuning] ${NAME}: ${callsigns} and ${types}: ${problem}`);
  }
  const wrong = arrivalsProblem(settings, fieldIds);
  if (wrong) throw new Error(`[tuning] ${NAME}: arrivals: ${wrong}`);
  const out = departuresProblem(settings, fieldIds);
  if (out) throw new Error(`[tuning] ${NAME}: departures: ${out}`);
  if (settings.flights > 0 && !facilityIds.includes(settings.inside)) throw new Error(`[tuning] ${NAME}: inside names no Facility: ${settings.inside}`);
  return settings;
}

module.exports = { loadTrafficSettings };
