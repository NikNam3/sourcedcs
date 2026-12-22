'use strict';

// Fixed per-theater facts: each theater's local-time offset from Zulu
// (docs/adr/0079), its transition altitude (decisions.md H62), the central
// meridian of its DCS projection, an optional magnetic-variation override
// (docs/adr/0085) and the map rectangle the terrain build samples (docs/adr/0133). They are the SOT's `theaters`
// domain (docs/wip/DES-SSOT-P05.md §5.4), read by src/reference-reader.js; this file turns the last answer into the
// table by theater name that TheaterContext and magnetic.js read. A wrong value is corrected in the SOT, never here.
//
// Never written by code. The offset used to be `gameTimeOffset`, a synced setting any controller could edit from the
// Airport panel and that only the topbar clock ever applied.

const log = require('./log').logger('theaters');

// An override is one of { fixedDeg } or { offsetDeg }, never both: which one
// wins would otherwise be a silent rule nobody wrote down.
function _validVariationOverride(v) {
  if (!v || typeof v !== 'object') return false;
  const fixed = Number.isFinite(v.fixedDeg), offset = Number.isFinite(v.offsetDeg);
  return fixed !== offset;
}

/** The DCS map rectangle the terrain build samples (docs/adr/0133): exactly {xMin, xMax, zMin, zMax}, min below max. */
function validTerrainExtent(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
  const keys = Object.keys(e).sort().join();
  if (keys !== 'xMax,xMin,zMax,zMin') return false;
  return [e.xMin, e.xMax, e.zMin, e.zMax].every(Number.isFinite) && e.xMin < e.xMax && e.zMin < e.zMax;
}

/** The whole Transverse Mercator block, where every constant is a number: DCS's map projection (transverse-mercator.js). */
const isTm = (tm) => Boolean(tm) && [tm.lon0, tm.fe, tm.fn, tm.k0].every(Number.isFinite);

/**
 * The theater table from a `theaters/all` answer.
 * @param {{state:string, value?:Array<{key:string, record:object}>}|null} known a sot-client Known, or null
 * @returns {Record<string, {utcOffsetHours:number, transitionAltFt?:number, tmCentralMeridianDeg?:number, tm?:object,
 *   magneticVariation?:{fixedDeg?:number, offsetDeg?:number}, terrainExtent?:{xMin:number, xMax:number, zMin:number, zMax:number}}>}
 *   `{}` with no OK answer. Only entries with a finite offset; an invalid optional field is dropped with a warning, the
 *   rest of the entry kept. The record's `tm` block gives `tmCentralMeridianDeg` (its `lon0`, for the convergence) and,
 *   when complete, stays as `tm`: where the map's edge is (traffic/map-edge.js).
 */
function theaterTable(known) {
  const out = {};
  if (!known || known.state !== 'OK' || !Array.isArray(known.value)) return out;
  for (const { key: name, record } of known.value) {
    if (typeof name !== 'string' || !record || typeof record !== 'object') continue;
    const { tm, ...rest } = record;
    delete rest.tmCentralMeridianDeg; // the record carries it only inside tm
    const clean = tm === undefined ? rest : { ...rest, tmCentralMeridianDeg: tm && tm.lon0, ...(isTm(tm) ? { tm } : {}) };
    if (!Number.isFinite(clean.utcOffsetHours)) {
      log.warn('no numeric utcOffsetHours — ignored', { theater: name });
      continue;
    }
    if ('transitionAltFt' in clean && !(Number.isFinite(clean.transitionAltFt) && clean.transitionAltFt > 0)) {
      log.warn('transitionAltFt is not a positive number — ignored', { theater: name });
      delete clean.transitionAltFt;
    }
    if ('tmCentralMeridianDeg' in clean && !Number.isFinite(clean.tmCentralMeridianDeg)) {
      log.warn('tm.lon0 is not a number — ignored, convergence unknown', { theater: name });
      delete clean.tmCentralMeridianDeg;
    }
    if ('terrainExtent' in clean && !validTerrainExtent(clean.terrainExtent)) {
      log.warn('terrainExtent must be {xMin, xMax, zMin, zMax}, finite, min below max — ignored', { theater: name });
      delete clean.terrainExtent;
    }
    if ('magneticVariation' in clean && !_validVariationOverride(clean.magneticVariation)) {
      log.warn('magneticVariation must be exactly one of {fixedDeg} or {offsetDeg} — ignored, the model applies', { theater: name });
      delete clean.magneticVariation;
    }
    out[name] = clean;
  }
  return out;
}

/**
 * The table of the latest answer, built again only when the answer changes (a new answer object).
 * @param {() => object|null} answer src/reference-reader.js `theaters`
 * @returns {() => Record<string, object>}
 */
function theaterTableOf(answer) {
  let source;
  let table = {};
  return () => {
    const known = answer();
    if (known !== source) { source = known; table = theaterTable(known); }
    return table;
  };
}

// A theater the table does not list, or one without transitionAltFt, has no transition altitude: there is no
// default (DES-SSOT rule 4, D10). TheaterContext answers null and every consumer handles it.

module.exports = { theaterTable, theaterTableOf, validTerrainExtent };
