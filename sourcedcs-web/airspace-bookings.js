'use strict';

/* Pure rules for bookings: the deconfliction separation, the altitude bounds
   and an airspace's band (docs/adr/0098 section 9). No I/O. The airspace
   conflict rule lives in the SOT's bookings domain. */

const SEPARATION_FT = 999;
/* the registry schema's altitude bounds (crc-sync airspace-schema.js isValidAltitude): whole feet, 0..100000 */
const MIN_ALTITUDE_FT = 0;
const MAX_ALTITUDE_FT = 100000;
function isValidAltitude(v) { return typeof v === 'number' && Number.isInteger(v) && v >= MIN_ALTITUDE_FT && v <= MAX_ALTITUDE_FT; }

function overlap(aS, aE, bS, bE) { return aS < bE && bS < aE; }

/* null lower = the surface, null upper = unbounded; bounds inclusive (ADR 0098 section 6) */
function altitudeInBand(altFt, def) {
  const lo = def && def.altLowerFt != null ? def.altLowerFt : -Infinity;
  const hi = def && def.altUpperFt != null ? def.altUpperFt : Infinity;
  return altFt >= lo && altFt <= hi;
}
function bandText(def) {
  const lo = def && def.altLowerFt != null ? def.altLowerFt + ' ft' : 'the surface';
  const hi = def && def.altUpperFt != null ? def.altUpperFt + ' ft' : 'unbounded';
  return lo + ' to ' + hi;
}

module.exports = { SEPARATION_FT, MIN_ALTITUDE_FT, MAX_ALTITUDE_FT, isValidAltitude, overlap, altitudeInBand, bandText };
