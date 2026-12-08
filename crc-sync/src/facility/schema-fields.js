'use strict';

// A facility file's `fields` (STATE-MODEL-PLAN-S2 S1, Task 3; DES-STATE-MODEL §6.4 G2; questions.md Q16, Q17): the
// airfields a Facility works, each with who works it, its surface owners and its runway ends. Pure; schema.js calls it.
//
//   "fields": { "<ICAO>": {
//     "towered": true,                                    tower operating (false: no tower, DES §6.4 G2)
//     "positions": ["OPS", ...],                          the Positions working the field (Q16): fieldsOf is a lookup
//     "surface": { "movementArea": "<pos>", "runways": "<pos>" },   towered only (Q17): GC's and LC's halves
//     "runways": [ { "id": "05/23", "ends": { "05": End, "23": End } } ] } }
//   End = { "threshold": { "lat", "lon" },                the landing threshold, degrees
//           "headingTrue": 52.7,                          the runway's true heading off this end, [0, 360)
//           "fafNm": null,                                the final approach fix's distance from the threshold (S10), or null
//           "luaw": { "nightIntersections": [], "notVisible": [], "departurePointVisible": true } }   towered only
//
// `luaw` is 7110.65 3-9-4's local rules for the end: whether the departure point is visible from the tower (3-9-4 e),
// the intersections LUAW may use between sunset and sunrise by facility directive (3-9-4 f), and those the tower cannot
// see (3-9-4 g: never LUAW there); an untowered field has no tower to issue
// LUAW, so its ends carry none (lane ruling, after Q17). A runway's two ends face each other (local; mid-review R2 M2):
// headings within END_PAIR.headingDeg of reciprocal and thresholds at least END_PAIR.apartM apart, or onRunway and
// finalNm (track-geometry.js) and the pavement (places.js) answer for the wrong end. `fields` may be `{}` (Q22). A field a file names, no other
// file names (checks.js). Every Position works at least one field when the file has any (Q16).

const { haversineM } = require('../geo.js');

const FIELD_ID = /^[A-Z0-9][A-Z0-9_-]{0,31}$/;
const END_ID = /^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/;
const FIELD_KEYS = Object.freeze(['towered', 'positions', 'surface', 'runways']);
const SURFACE_KEYS = Object.freeze(['movementArea', 'runways']);
const END_KEYS = Object.freeze(['threshold', 'headingTrue', 'fafNm', 'luaw']);
const LUAW_LISTS = Object.freeze(['nightIntersections', 'notVisible']);
const LUAW_KEYS = Object.freeze([...LUAW_LISTS, 'departurePointVisible']);

const END_PAIR = Object.freeze({ headingDeg: 10, apartM: 300 });

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const strayOf = (o, keys) => Object.keys(o).find(k => !keys.includes(k));
const isUniqueNames = (v) => Array.isArray(v) && v.every(x => typeof x === 'string' && x !== '') && new Set(v).size === v.length;

function checkPositions(at, field, positions) {
  if (!own(field, 'positions')) return `${at}.positions: missing (Q16: the Positions working the field)`;
  if (!isUniqueNames(field.positions) || !field.positions.length) return `${at}.positions: must be a non-empty list of unique Position ids`;
  const unknown = field.positions.find(p => !positions.includes(p));
  return unknown ? `${at}.positions: names unknown Position ${unknown}` : null;
}

function checkSurface(at, field, positions) {
  if (!field.towered) return own(field, 'surface') ? `${at}.surface: refused on an untowered field (Q17)` : null;
  if (!own(field, 'surface')) return `${at}.surface: required on a towered field (Q17)`;
  const surface = field.surface;
  if (!isPlainObject(surface)) return `${at}.surface: must be { movementArea, runways }`;
  const stray = strayOf(surface, SURFACE_KEYS);
  if (stray) return `${at}.surface: unknown key ${stray}`;
  for (const [key, what] of [['runways', 'runway owner'], ['movementArea', 'movement-area owner']]) {
    const owner = surface[key];
    if (typeof owner !== 'string' || !owner) return `${at}.surface.${key}: no ${what}`;
    if (!positions.includes(owner)) return `${at}.surface.${key}: ${owner} is not a Position of this Facility`;
    if (!field.positions.includes(owner)) return `${at}.surface.${key}: ${owner} does not work the field (fields.<id>.positions, Q16)`;
  }
  return null;
}

function checkLuaw(at, luaw) {
  if (!isPlainObject(luaw)) return `${at}: must be { ${LUAW_KEYS.join(', ')} }`;
  const stray = strayOf(luaw, LUAW_KEYS);
  if (stray) return `${at}: unknown key ${stray}`;
  for (const key of LUAW_LISTS) if (!isUniqueNames(luaw[key])) return `${at}.${key}: must be a list of unique intersection names`;
  if (typeof luaw.departurePointVisible !== 'boolean') return `${at}.departurePointVisible: must be true or false`;
  return null;
}

function checkEnd(at, end, towered) {
  if (!isPlainObject(end)) return `${at}: must be { ${END_KEYS.join(', ')} }`;
  const stray = strayOf(end, END_KEYS);
  if (stray) return `${at}: unknown key ${stray}`;
  const t = end.threshold;
  if (!isPlainObject(t) || strayOf(t, ['lat', 'lon']) || !Number.isFinite(t.lat) || !Number.isFinite(t.lon)
    || Math.abs(t.lat) > 90 || Math.abs(t.lon) > 180) return `${at}.threshold: must be { lat, lon } in degrees`;
  if (!Number.isFinite(end.headingTrue) || end.headingTrue < 0 || end.headingTrue >= 360) return `${at}.headingTrue: must be degrees true, 0 to under 360`;
  if (!own(end, 'fafNm')) return `${at}.fafNm: missing (null when the end has no final approach fix)`;
  if (end.fafNm !== null && !(Number.isFinite(end.fafNm) && end.fafNm > 0)) return `${at}.fafNm: must be a distance in NM or null`;
  if (!towered) return own(end, 'luaw') ? `${at}.luaw: refused on an untowered field (no tower issues LUAW, 3-9-4)` : null;
  if (!own(end, 'luaw')) return `${at}.luaw: required on a towered field`;
  return checkLuaw(`${at}.luaw`, end.luaw);
}

/** A two-end runway whose ends do not face each other (see the head), or null. */
function checkEndPair(rat, runway, ends) {
  if (ends.length !== 2) return null;
  const [a, b] = ends.map(e => runway.ends[e]);
  const off = Math.abs((((a.headingTrue - b.headingTrue) % 360) + 360) % 360 - 180);
  if (off > END_PAIR.headingDeg) {
    return `${rat}: runway ${runway.id}'s ends are ${off.toFixed(1)}° off reciprocal (headingTrue ${a.headingTrue} and ${b.headingTrue}; at most ${END_PAIR.headingDeg}°)`;
  }
  const apart = haversineM(a.threshold.lat, a.threshold.lon, b.threshold.lat, b.threshold.lon);
  if (apart < END_PAIR.apartM) return `${rat}: runway ${runway.id}'s thresholds are ${Math.round(apart)} m apart (at least ${END_PAIR.apartM} m)`;
  return null;
}

function checkRunways(at, field) {
  if (!Array.isArray(field.runways) || !field.runways.length) return `${at}.runways: must be a non-empty list of runways`;
  const seen = new Set();
  for (const [i, runway] of field.runways.entries()) {
    const rat = `${at}.runways[${i}]`;
    if (!isPlainObject(runway)) return `${rat}: must be { id, ends }`;
    const stray = strayOf(runway, ['id', 'ends']);
    if (stray) return `${rat}: unknown key ${stray}`;
    if (!isPlainObject(runway.ends) || !Object.keys(runway.ends).length) return `${rat}.ends: must be { <end>: End }`;
    const ends = Object.keys(runway.ends).sort(); // "23" is an integer key, so JSON order is lost: ends sort as text
    const bad = ends.find(e => !END_ID.test(e));
    if (bad) return `${rat}.ends: ${JSON.stringify(bad)} is not a runway end (01-36, then L, C or R)`;
    const named = typeof runway.id === 'string' ? runway.id.split('/') : [];
    if (named.length !== ends.length || !ends.every(e => named.includes(e))) return `${rat}: id ${runway.id} does not name its ends ${ends.join('/')}`;
    for (const e of ends) {
      if (seen.has(e)) return `${rat}: end ${e} is on two runways`;
      seen.add(e);
      const problem = checkEnd(`${rat}.ends.${e}`, runway.ends[e], field.towered);
      if (problem) return problem;
    }
    const pair = checkEndPair(rat, runway, ends);
    if (pair) return pair;
  }
  return null;
}

function checkField(at, field, positions) {
  if (!isPlainObject(field)) return `${at}: must be { ${FIELD_KEYS.join(', ')} }`;
  const stray = strayOf(field, FIELD_KEYS);
  if (stray) return `${at}: unknown key ${stray}`;
  if (typeof field.towered !== 'boolean') return `${at}.towered: must be true or false`;
  return checkPositions(at, field, positions) || checkSurface(at, field, positions) || checkRunways(at, field);
}

/** @returns {string|null} the first problem of `c.fields`, or null */
function checkFields(c) {
  for (const [id, field] of Object.entries(c.fields)) {
    if (!FIELD_ID.test(id)) return `fields: ${JSON.stringify(id)} is not a field id (upper-case letters, digits, - and _)`;
    const problem = checkField(`fields.${id}`, field, c.positions);
    if (problem) return problem;
  }
  const fields = Object.values(c.fields);
  if (!fields.length) return null;
  const idle = c.positions.find(p => !fields.some(f => f.positions.includes(p)));
  return idle ? `fields: Position ${idle} works no field (every Position of a Facility with fields works one, Q16)` : null;
}

/** Every towered field's surface owners, in file order (a checked file). */
function surfaceOwnersOf(c) {
  return Object.values(c.fields).filter(f => f.towered).flatMap(f => [f.surface.movementArea, f.surface.runways]);
}

/** Every towered field's runway owner (a checked file). */
function runwayOwnersOf(c) {
  return Object.values(c.fields).filter(f => f.towered).map(f => f.surface.runways);
}

module.exports = { FIELD_ID, END_ID, END_PAIR, checkFields, surfaceOwnersOf, runwayOwnersOf };
