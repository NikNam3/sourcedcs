'use strict';

// The PAR approaches in force (docs/adr/0190 §4.5, V26-PLAN-PAR): one per runway end whose facility file carries a `par`
// (directory.parEndsOf), in field order and end order. Pure: the world and the seams are passed in.
//
// A value in force is the PAR controller's (the end's place fact `parApproach`, decisions H153) where one is set, else the
// file's; a file TDZE of null is the threshold's DCS terrain elevation (`elevationFt`, the cache crc-sync reads at mission
// load, ADR 0133), rounded to the foot. No terrain there: no TDZE, the elevation is INOP and the azimuth still works
// (7110.65 5-12-10 b: the azimuth portion of the PAR can still give a surveillance approach). DA = TDZE + DH.
//
// The final approach course is the runway's true heading (`endGeometry(end).headingTrue`): the course of 5-12-4's course
// guidance is the centreline ([SOURCE-DEFINED]: no offset PAR course in the file). It is shown magnetic at the threshold (`variationAt`, the World Magnetic Model at the mission date,
// ADR 0085), in whole degrees 1..360.
//
// Each value carries its words (grammar/par-approach.js WORDS, CLEAR_WORDS) so the client composes an entry without
// quoting the grammar (it holds no rule, flight-client-no-rules.test.mjs).

const { PAR_VALUE_FIELDS } = require('../flight/facts/place/par-values.js');
const { WORDS, CLEAR_WORDS } = require('../flight/grammar/par-approach.js');

const FILE_KEY = Object.freeze({ tdzeFt: 'tdzeFt', tchFt: 'tchFt', dhFt: 'dhFt', gpaDeg: 'angleDeg' });
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const whole = (d) => (fin(d) ? (Math.round(((d % 360) + 360) % 360) % 360) || 360 : null);

/** The file's values, a null TDZE resolved from the terrain (null when the terrain does not know it). */
function defaultsOf(par, threshold, elevationFt) {
  const out = {};
  for (const f of PAR_VALUE_FIELDS) out[f] = par[FILE_KEY[f]];
  if (out.tdzeFt === null) {
    const ft = elevationFt(threshold.lat, threshold.lon);
    out.tdzeFt = fin(ft) ? Math.round(ft) : null;
  }
  return out;
}

/**
 * One approach.
 * @returns {object|null} `{ id, field, courseTrueDeg, courseMagneticDeg, values, daFt, sensor, ref }`; `ref` is the
 *   geometry geometry.js measures against and stays on the server
 */
function approachOf(end, { directory, world, elevationFt, variationAt }) {
  const par = directory.parOf(end);
  const g = directory.endGeometry(end);
  if (!par || !g) return null;
  const defaults = defaultsOf(par, g.threshold, elevationFt);
  const setValues = world.places?.[end]?.facts?.parApproach?.values ?? {};
  const values = PAR_VALUE_FIELDS.map((key) => {
    const set = fin(setValues[key]);
    return { key, word: WORDS[key], clearWord: CLEAR_WORDS[key], value: set ? setValues[key] : defaults[key], default: defaults[key], set };
  });
  const v = Object.fromEntries(values.map(x => [x.key, x.value]));
  const variation = variationAt(g.threshold.lat, g.threshold.lon);
  return {
    id: end,
    field: directory.fieldOf(end),
    courseTrueDeg: g.headingTrue,
    courseMagneticDeg: fin(variation) ? whole(g.headingTrue - variation) : null,
    values,
    daFt: v.tdzeFt === null ? null : v.tdzeFt + v.dhFt,
    sensor: v.tdzeFt === null ? { elevation: 'INOP', azimuth: 'OK', reason: 'NO_TDZE' } : { elevation: 'OK', azimuth: 'OK', reason: null },
    ref: { refLat: g.threshold.lat, refLon: g.threshold.lon, courseTrueDeg: g.headingTrue, tdzeFt: v.tdzeFt, tchFt: v.tchFt, gpaDeg: v.gpaDeg, dhFt: v.dhFt },
  };
}

/**
 * Every PAR approach, in the directory's field and end order.
 * @param {object} d
 * @param {object} d.directory fieldIds, parEndsOf, parOf, endGeometry, fieldOf
 * @param {object} d.world the flight world (its `places`)
 * @param {(lat, lon) => number|null} d.elevationFt the terrain's elevation in feet, null where it has none
 * @param {(lat, lon) => number|null} d.variationAt magnetic variation, east positive
 * @returns {object[]}
 */
function approachesOf(d) {
  return d.directory.fieldIds().flatMap(field => d.directory.parEndsOf(field)).map(end => approachOf(end, d)).filter(Boolean);
}

module.exports = { approachesOf, approachOf };
