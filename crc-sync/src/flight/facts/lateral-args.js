'use strict';

// The argument checks of the lateral fact's bigger kinds, hold and approach (STATE-MODEL-PLAN-S1 Task 3; 7110.65
// 4-6-1, 4-6-4, 4-8-1, 4-8-6, 4-8-7, TBL 2-3-12). Each answers the stored value or a refusal, never both.

const { checkArgs, knownEnd } = require('../fact-kit.js');
const { refuse, isRefusal } = require('../refusal.js');
const { keysProblem } = require('./values-check.js');

/** TBL 2-3-12's approach abbreviations, and LOC (local): "CLEARED LOCALIZER APPROACH" (4-8-1). */
const APPROACH_TYPES = Object.freeze(['ILS', 'LOC', 'PA', 'SA', 'VA', 'CT', 'TAC', 'RNAV', 'GPS', 'NDB', 'VR', 'BC', 'FMS']);
/**
 * The radar approaches (TBL 2-3-12 PA, SA): flown on a radar controller's guidance, so they are announced, not cleared
 * (7110.65 5-9-4 c: "approach clearance except when conducting a radar approach"; 5-10-2 b 1: "THIS WILL BE A P-A-R/
 * SURVEILLANCE APPROACH TO …").
 */
const RADAR_APPROACHES = Object.freeze(['PA', 'SA']);
/** The approaches flown from a published chart: all but the radar, visual and contact ones. */
const CHART_APPROACHES = Object.freeze(APPROACH_TYPES.filter(a => !['PA', 'SA', 'VA', 'CT'].includes(a)));
/** Which procedure of a chart that has a high and a low one (4-8-1 a 1 b). */
const STARTS = Object.freeze(['HI', 'LO']);
const DIRECTIONS = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
const TURNS = ['L', 'R'];

const isAlt = (n) => Number.isInteger(n) && n >= 1 && n <= 999;
const isLeg = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const optBool = (v) => v === undefined || typeof v === 'boolean';

/**
 * The stored hold `{ fix, dir, legNm, legMin, turns, efc, noDelay, via }` or a refusal: BAD_ARGS, UNKNOWN_FIX, and
 * HOLD_NEEDS_EFC when neither an EFC nor "no delay expected" is given (4-6-1 c; questions.md Q9).
 */
function holdOf(args, lookups) {
  const bad = checkArgs(args, { required: ['fix', 'turns'], optional: ['dir', 'legNm', 'legMin', 'efc', 'noDelay', 'via'] });
  if (bad) return bad;
  const { fix, dir = null, legNm = null, legMin = null, turns, efc = null, noDelay = false, via = null } = args;
  if (dir !== null && !DIRECTIONS.includes(dir)) return refuse('BAD_ARGS', { detail: `direction ${dir}` });
  if ((legNm !== null && !isLeg(legNm)) || (legMin !== null && !isLeg(legMin))) return refuse('BAD_ARGS', { detail: 'leg length' });
  if (legNm !== null && legMin !== null) return refuse('BAD_ARGS', { detail: 'leg in miles or minutes, not both' });
  if (!TURNS.includes(turns)) return refuse('BAD_ARGS', { detail: `turns ${turns}` });
  if (efc !== null && !Number.isFinite(efc)) return refuse('BAD_ARGS', { detail: 'efc is a mission time' });
  if (typeof noDelay !== 'boolean') return refuse('BAD_ARGS', { detail: 'noDelay is a boolean' });
  if (via !== null && (typeof via !== 'string' || !via)) return refuse('BAD_ARGS', { detail: 'via' });
  if (efc !== null && noDelay) return refuse('BAD_ARGS', { detail: 'an EFC or no delay expected, not both' });
  if (efc === null && !noDelay) return refuse('HOLD_NEEDS_EFC');
  if (typeof fix !== 'string' || !lookups.isFix(fix)) return refuse('UNKNOWN_FIX', { detail: String(fix) });
  return { fix, dir, legNm, legMin, turns, efc, noDelay, via };
}

/**
 * The stored approach `{ type, start, runwayEnd, straightIn, circling, sidestep, maintainUntilEstablished }` or BAD_ARGS
 * (another type, a runway end the lookups do not know, more than one of straight-in, circling and side-step). `start` is one of STARTS, or null: none was said.
 */
function approachOf(args, lookups) {
  const bad = checkArgs(args, { required: ['type', 'runwayEnd'],
    optional: ['start', 'straightIn', 'circling', 'sidestep', 'maintainUntilEstablished', 'speedRestated'] });
  if (bad) return bad;
  const { type, start = null, runwayEnd, straightIn, circling, sidestep, maintainUntilEstablished = null, speedRestated } = args;
  if (!APPROACH_TYPES.includes(type)) return refuse('BAD_ARGS', { detail: `approach type ${type}` });
  if (start !== null && !(STARTS.includes(start) && CHART_APPROACHES.includes(type))) return refuse('BAD_ARGS', { detail: `${start} ${type}` });
  if (!knownEnd(lookups, runwayEnd)) return refuse('BAD_ARGS', { detail: `unknown runway end ${runwayEnd}` });
  if (![straightIn, circling, sidestep, speedRestated].every(optBool)) return refuse('BAD_ARGS', { detail: 'a flag is not a boolean' });
  if ([straightIn, circling, sidestep].filter(Boolean).length > 1) return refuse('BAD_ARGS', { detail: 'straight-in, circling or side-step: one' });
  if (maintainUntilEstablished !== null && !isAlt(maintainUntilEstablished)) return refuse('BAD_ARGS', { detail: 'maintainUntilEstablished' });
  return { type, start, runwayEnd, straightIn: !!straightIn, circling: !!circling, sidestep: !!sidestep, maintainUntilEstablished };
}

const STORED_KEYS = {
  hold: ['fix', 'dir', 'legNm', 'legMin', 'turns', 'efc', 'noDelay', 'via'],
  approach: ['type', 'start', 'runwayEnd', 'straightIn', 'circling', 'sidestep', 'maintainUntilEstablished', 'joins'],
};

/** Why a stored hold or approach is not one (persist check: every key, then the same rules as a new one), or null. */
function storedProblem(kind, value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return `${kind} is not an object`;
  const keys = keysProblem(value, STORED_KEYS[kind]);
  if (keys) return `${kind}: ${keys}`;
  if (kind === 'approach' && !isJoins(value.joins)) return 'approach: joins';
  const got = kind === 'hold'
    ? holdOf(Object.fromEntries(Object.entries(value).filter(([k, v]) => v !== null && !(k === 'noDelay' && v === false))), { isFix: () => true })
    : approachOf(Object.fromEntries(Object.entries(value).filter(([k, v]) => v !== null && v !== false && k !== 'joins')), { fieldOf: () => 'stored' });
  return isRefusal(got) ? `${kind}: ${got.detail || got.refusal}` : null;
}

const isHeading = (n) => Number.isInteger(n) && n >= 1 && n <= 360;

/**
 * What a flight was doing when it was cleared for the approach, which is how it joins it (4-8-1 note 8, 5-9-1): `{ heading }`
 * on a vector (null: no number, a runway heading or none), `{ fix }` direct to it or holding there, null on its route. A new
 * approach clearance keeps the old one's.
 */
function joinsFrom({ state, values: v }) {
  if (state === 'VECTORED') return { heading: isHeading(v.heading) ? v.heading : null };
  if (state === 'DIRECT') return { fix: v.fix };
  if (state === 'HOLDING') return { fix: v.hold.fix };
  return state === 'APPROACH_CLEARED' ? v.approach.joins : null;
}

/** Is `joins` one of joinsFrom's? */
function isJoins(joins) {
  if (joins === null) return true;
  if (typeof joins !== 'object' || Array.isArray(joins) || Object.keys(joins).length !== 1) return false;
  return Object.hasOwn(joins, 'heading') ? joins.heading === null || isHeading(joins.heading) : typeof joins.fix === 'string' && joins.fix !== '';
}

module.exports = { APPROACH_TYPES, CHART_APPROACHES, STARTS, RADAR_APPROACHES, DIRECTIONS, holdOf, approachOf, joinsFrom, storedProblem };
