'use strict';

// The PAR approach values (docs/adr/0190, moved from surveillance/par.js; ADR 0130, decisions H153): the
// threshold-relative values a PAR approach is measured against, which the PAR controller may set at run time. TDZE, TCH,
// decision height (DA = TDZE + DH) and the glidepath angle. The ranges are OURS (no order gives a range a controller may
// type): TDZE and TCH as a facility file allows them; DH 100 to 1,000 ft above TDZE (a Category I 200 ft and a lower
// military PAR minimum both fit); the angle 2.50 to 3.50 degrees around the usual 3.00 (not quoted from TERPS: ours).
// Whole feet, hundredths of a degree. Pure: the facility schema, the place fact and the sensor read the one list.
//
// The facility file names the angle `angleDeg` (as an end's `glidepath` does); the fact and the wire name it `gpaDeg`
// (the "glidepath angle" of 8200.1D). FILE_KEY is the one place that maps them.

const PAR_VALUE_FIELDS = Object.freeze(['tdzeFt', 'tchFt', 'dhFt', 'gpaDeg']);
const PAR_VALUE_LIMITS = Object.freeze({
  tdzeFt: Object.freeze({ min: -1500, max: 15000, step: 1, unit: 'ft' }),
  tchFt: Object.freeze({ min: 0, max: 200, step: 1, unit: 'ft' }),
  dhFt: Object.freeze({ min: 100, max: 1000, step: 1, unit: 'ft' }),
  gpaDeg: Object.freeze({ min: 2.5, max: 3.5, step: 0.01, unit: 'deg' }),
});
/** The value's key in a facility file's `ends[E].par`. */
const FILE_KEY = Object.freeze({ tdzeFt: 'tdzeFt', tchFt: 'tchFt', dhFt: 'dhFt', gpaDeg: 'angleDeg' });

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const rounded = (lim, v) => (lim.step === 1 ? Math.round(v) : Math.round(v * 100) / 100) + 0; // + 0: never -0

/**
 * One typed value, checked and rounded to its step. `null` clears it (the file's value applies again).
 * @returns {{ok:true, value:number|null}|{ok:false, detail:string}}
 */
function validateParValue(field, value) {
  const lim = own(PAR_VALUE_LIMITS, field) ? PAR_VALUE_LIMITS[field] : null;
  if (!lim) return { ok: false, detail: `unknown PAR approach value ${field} (${PAR_VALUE_FIELDS.join(', ')})` };
  if (value === null) return { ok: true, value: null };
  if (!fin(value)) return { ok: false, detail: `${field} must be a number, or null (the file's value)` };
  const v = rounded(lim, value);
  if (v < lim.min || v > lim.max) return { ok: false, detail: `${field} must be from ${lim.min} to ${lim.max} ${lim.unit}` };
  return { ok: true, value: v };
}

/** A value a facility file may hold: within the limits and already on the step. `nullable` (TDZE: the terrain's). */
function fileValueProblem(field, value, { nullable = false } = {}) {
  const lim = PAR_VALUE_LIMITS[field];
  const words = `must be from ${lim.min} to ${lim.max} ${lim.unit}, to ${lim.step}${nullable ? ', or null' : ''}`;
  if (value === null) return nullable ? null : words;
  if (!fin(value) || rounded(lim, value) !== value || value < lim.min || value > lim.max) return words;
  return null;
}

module.exports = { PAR_VALUE_FIELDS, PAR_VALUE_LIMITS, FILE_KEY, validateParValue, fileValueProblem };
