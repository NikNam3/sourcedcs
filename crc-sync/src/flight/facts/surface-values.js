'use strict';

// The values of the surface fact and their stored shape (docs/wip/DES-STATE-MODEL.md §5.2 surface, §5.9;
// STATE-MODEL-PLAN-S1 Task 6):
//   { runwayEnd: string|null, intersection: string|null, taxiRoute: string[]|null, holdShort: string[],
//     landingType: LANDING_TYPES|null, continue: boolean, restrictedLowApproach: boolean, before: string|null,
//     afterLanding: boolean, departedFrom: string|null, crossing: string[], held: boolean, stand: string|null }
// afterLanding: TAXIING or HOLDING_SHORT on the way in from a landing (a taxi from LANDED, kept through hold shorts and
// further taxis; STATE-MODEL-PLAN-S2 Task 2, questions.md Q42: parking after a landing ends the record).
// departedFrom: AIRBORNE or CLEARED_TO_LAND, the field of the runway end the flight left (STATE-MODEL-PLAN-S2 Task 5,
// questions.md Q26): set by `airborne` off a runway (a takeoff, a touch-and-go), kept through a go-around, `land` and
// `continue`, cleared by `landed`; null when it left no known end. world-reads.js `departureFieldOf` reads it once the flight is airborne.
// crossing: TAXIING or HOLDING_SHORT, the runway ends it was cleared to cross on this taxi route (3-7-2 c); a new taxi clearance starts it anew.
// held: TAXIING or HOLDING_SHORT, it was told to hold position (3-7-2) and not yet to continue.
// stand: TAXIING or HOLDING_SHORT, the parking place it was told to taxi to, by the name on it.
// Each value is set only in the states that carry it (check below); every transition builds its values from base().

const { keysProblem } = require('./values-check.js');

/** The landing types (3-8-1, 3-10-5; TBL 2-3-11 L, and the local TG SG LA OPT). */
const LANDING_TYPES = Object.freeze(['FULL_STOP', 'TOUCH_AND_GO', 'STOP_AND_GO', 'LOW_APPROACH', 'OPTION']);

/** The surface states on the ground (the clearance's release and void time read it too: one list, mid review B10). */
const GROUND = Object.freeze(['PARKED', 'TAXIING', 'HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF', 'LANDED']);

const KEYS = ['runwayEnd', 'intersection', 'taxiRoute', 'holdShort', 'landingType', 'continue', 'restrictedLowApproach', 'before',
  'afterLanding', 'departedFrom', 'crossing', 'held', 'stand'];
const ON_RUNWAY = ['HOLDING_SHORT', 'LUAW', 'CLEARED_FOR_TAKEOFF', 'CLEARED_TO_LAND'];
const TAXI = ['TAXIING', 'HOLDING_SHORT'];

/** Every value at its empty meaning, `over` replacing some. */
function base(over = {}) {
  return { runwayEnd: null, intersection: null, taxiRoute: null, holdShort: [], landingType: null, continue: false,
    restrictedLowApproach: false, before: null, afterLanding: false, departedFrom: null, crossing: [], held: false, stand: null, ...over };
}

const isName = (x) => typeof x === 'string' && x.length > 0;
const isNames = (x) => Array.isArray(x) && x.every(isName);

/** Why `{ state, values }` is not a stored surface, or null. */
function check({ state, values: v }) {
  const keys = keysProblem(v, KEYS);
  if (keys) return keys;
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
  if (typeof v.afterLanding !== 'boolean' || (v.afterLanding && !TAXI.includes(state))) return 'afterLanding';
  if (!isNames(v.crossing) || (v.crossing.length > 0 && !TAXI.includes(state))) return 'crossing';
  if (typeof v.held !== 'boolean' || (v.held && !TAXI.includes(state))) return 'held';
  if (v.stand !== null && (!TAXI.includes(state) || !isName(v.stand))) return 'stand';
  if (v.departedFrom !== null && (!['AIRBORNE', 'CLEARED_TO_LAND'].includes(state) || !isName(v.departedFrom))) return `departedFrom in ${state}`;
  return null;
}

module.exports = { LANDING_TYPES, GROUND, base, check };
