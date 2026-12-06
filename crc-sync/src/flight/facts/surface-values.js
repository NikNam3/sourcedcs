'use strict';

// The values of the surface fact and their stored shape (docs/wip/DES-STATE-MODEL.md §5.2 surface, §5.9;
// STATE-MODEL-PLAN-S1 Task 6):
//   { runwayEnd: string|null, intersection: string|null, taxiRoute: string[]|null, holdShort: string[],
//     landingType: LANDING_TYPES|null, continue: boolean, restrictedLowApproach: boolean, before: string|null }
// Each value is set only in the states that carry it (check below); every transition builds its values from base().

/** The landing types (3-8-1, 3-10-5; TBL 2-3-11 L, and the local TG SG LA OPT). */
const LANDING_TYPES = Object.freeze(['FULL_STOP', 'TOUCH_AND_GO', 'STOP_AND_GO', 'LOW_APPROACH', 'OPTION']);

const KEYS = ['runwayEnd', 'intersection', 'taxiRoute', 'holdShort', 'landingType', 'continue', 'restrictedLowApproach', 'before'];
const ON_RUNWAY = ['HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF', 'CLEARED_TO_LAND'];
const TAXI = ['TAXIING', 'HOLDING_SHORT'];

/** Every value at its empty meaning, `over` replacing some. */
function base(over = {}) {
  return { runwayEnd: null, intersection: null, taxiRoute: null, holdShort: [], landingType: null, continue: false,
    restrictedLowApproach: false, before: null, ...over };
}

const isName = (x) => typeof x === 'string' && x.length > 0;
const isNames = (x) => Array.isArray(x) && x.every(isName);

/** Why `{ state, values }` is not a stored surface, or null. */
function check({ state, values: v }) {
  const keys = Object.keys(v);
  if (keys.length !== KEYS.length || !KEYS.every(k => keys.includes(k))) return `values keys are ${KEYS.join(' ')}`;
  const endRequired = ON_RUNWAY.includes(state) || (state === 'AIRBORNE' && v.continue === true);
  const endAllowed = endRequired || state === 'LANDED';
  if (v.runwayEnd === null ? endRequired : !endAllowed || !isName(v.runwayEnd)) return `runwayEnd in ${state}`;
  if (v.intersection !== null && (!['LUAW', 'CLEARED_FOR_TAKEOFF'].includes(state) || !isName(v.intersection))) return 'intersection';
  if (v.taxiRoute !== null && (!TAXI.includes(state) || !isNames(v.taxiRoute))) return 'taxiRoute';
  if (!isNames(v.holdShort) || (v.holdShort.length > 0 && !TAXI.includes(state))) return 'holdShort';
  if (v.landingType === null ? state === 'CLEARED_TO_LAND' : !['CLEARED_TO_LAND', 'LANDED'].includes(state) || !LANDING_TYPES.includes(v.landingType)) {
    return `landingType in ${state}`;
  }
  if (typeof v.continue !== 'boolean' || (v.continue && state !== 'AIRBORNE')) return 'continue';
  if (typeof v.restrictedLowApproach !== 'boolean' || (v.restrictedLowApproach && v.landingType !== 'LOW_APPROACH')) return 'restrictedLowApproach';
  if (state === 'CLEARED_FOR_TAKEOFF' ? !['HOLDING_SHORT', 'LUAW'].includes(v.before) : v.before !== null) return 'before';
  return null;
}

module.exports = { LANDING_TYPES, base, check };
