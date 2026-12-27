'use strict';

// The clearance and its release (docs/wip/DES-STATE-MODEL.md §5.2 clearance, H202; STATE-MODEL-PLAN-S1 Task 5;
// questions.md Q11, Q13). States NONE, CLEARED, HOLD_FOR_RELEASE, RELEASED, VOID_PASSED.
//  - At a towered field the release belongs to the runway end's release owner (the switch, Task 13 drives
//    holdForRelease / released); `clear` may not state one. The tower never holds a release on itself: no kind here
//    lets it (H202).
//  - At a field without an operating tower (or none known: Q13, the conservative reading) the release is never silent
//    (4-3-4): `clear` carries REL, HFR or a release time; REL or a release time is RELEASED, HFR is HOLD_FOR_RELEASE.
//    HFR names its expected delay (4-3-4 b 2: "include departure delay information"; ADR 0191 §4, one entry) and no void
//    time (4-3-4 b 1: not valid until released; the later release carries the void time, f).
//  - An airborne flight (a pop-up or airborne pickup, 4-2-8) is not a departure: 4-3-4 binds "Departures from an
//    airport without an operating control tower", so its clearance states no release and is CLEARED; a typed release
//    or its times are BAD_ARGS (final review 1 #1).
//  - VOID_PASSED (4-3-4 f note) only on the ground and only once the void time is past; the clearance stays, and a new
//    release lifts it.
// Values: asFiled, route, limit (null = the destination), destination, depFreq, code, expectAlt, release ('REL'|'HFR'),
// releaseAt (earliest), voidAt (latest), expectedDelay (minutes), restrictions, runwayEnd (whose release is awaited),
// standing (true only in RELEASED: the release is the runway end's standing one, AUTO, effect row 12; set by an effect
// or the world, never typed; questions.md Q2). A standing release is taken back when the end's switch goes REQUIRED
// (holdForRelease from RELEASED, effect row 30: "every departure off this end waits for the release owner's release",
// 4-3-4 b, H202); an owner's own release is never taken back.
// A standing release is the switch of one runway end, so it names that end: RELEASED carries `runwayEnd` exactly while
// `standing` (mid review R1 I1; 4-3-4 b, H202). The flight in the queue at another end takes it back (row 12: held at a
// REQUIRED end, standing again at an AUTO one, `released` from a standing RELEASED); runway-checks.js refuses a takeoff
// off a REQUIRED end on a standing release made for another.

const { defineFact, checkArgs, knownEnd } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem, oneOfOrNull, textOrNull, numberOrNull, firstProblem } = require('./values-check.js');
const A = require('./clearance-args.js');
const { GROUND } = require('./surface-values.js');
const { filedDeparture } = require('./surface-field.js');
const { subjectFact, subjectFlight, subjectTrack } = require('../read-subject.js');
const { codeHeldBy, departureFieldOf } = require('../world-reads.js');

const STATES = ['NONE', 'CLEARED', 'HOLD_FOR_RELEASE', 'RELEASED', 'VOID_PASSED'];
const KEYS = ['asFiled', 'route', 'limit', 'destination', 'depFreq', 'code', 'expectAlt', 'release', 'releaseAt',
  'voidAt', 'expectedDelay', 'restrictions', 'runwayEnd', 'standing'];
const BOOLEANS = ['asFiled', 'standing'];
const EMPTY = Object.freeze(Object.fromEntries(KEYS.map(k => [k, BOOLEANS.includes(k) ? false : null])));
const RELEASES = ['REL', 'HFR'];

const notFrom = (fact, states, kind) => (states.includes(fact.state) ? null : refuse('BAD_TRANSITION', { detail: `${kind} from ${fact.state}` }));

/** The one field the clearing Position works, or null when it works none or several. */
function hatsField(ctx) {
  const fields = ctx.hat ? ctx.lookups.fieldsOf(ctx.hat) : [];
  return fields.length === 1 ? fields[0] : null;
}

/**
 * The departure field is towered (Q13: not known means untowered): world-reads.js's, over the world the transition sees,
 * else the plan's departure as filed (a satellite no file names, ADR 0191 §4), else, for a strip made by hand without a
 * plan, the one field the clearing Position works.
 */
function towered(ctx) {
  const field = departureFieldOf(ctx.world, ctx.subjectId, ctx.lookups) ?? filedDeparture(ctx.subjectId, ctx.lookups) ?? hatsField(ctx);
  return field !== null && field !== undefined && ctx.lookups.towered(field) === true;
}

/** The flight is shown in the air: its surface fact off the ground, or its track airborne (unknown proves nothing). */
function airborne(ctx) {
  const surface = subjectFact(ctx, 'surface');
  if (surface && !GROUND.includes(surface.state)) return true;
  return subjectTrack(ctx)?.airborne === true;
}

/**
 * The release stated in `clear`, checked against the flight and the field (4-3-4, H202). Airborne, none is stated (a
 * release is for a departure). At a towered field nothing of the release is typed into the clearance, not even a void
 * time (4-3-4 f: void times are for fields without an operating tower; the release owner's `released` would overwrite
 * it, mid review B5).
 */
function holdProblem({ release, releaseAt, voidAt, expectedDelay }) {
  if (release !== 'HFR') return expectedDelay === undefined ? null : refuse('BAD_ARGS', { detail: 'an expected delay goes with a hold for release (4-3-4 b 2)' });
  if (releaseAt !== undefined) return refuse('BAD_ARGS', { detail: 'hold for release with a release time' });
  if (voidAt !== undefined) return refuse('BAD_ARGS', { detail: 'hold for release with a void time: the release carries it (4-3-4 b 1, f)' });
  return Number.isInteger(expectedDelay) && expectedDelay >= 0 ? null
    : refuse('BAD_ARGS', { detail: 'hold for release names the expected delay, as HFR 10M (4-3-4 b 2)' });
}

function releaseProblem(args, ctx) {
  const { release, releaseAt, voidAt, expectedDelay } = args;
  if (release !== undefined && !RELEASES.includes(release)) return refuse('BAD_ARGS', { detail: `release ${release} is not REL or HFR` });
  const stated = release !== undefined || releaseAt !== undefined || voidAt !== undefined || expectedDelay !== undefined;
  if (airborne(ctx)) return stated ? refuse('BAD_ARGS', { detail: 'airborne: a release is for a departure (4-3-4)' }) : null;
  if (towered(ctx)) {
    return stated
      ? refuse('BAD_ARGS', { detail: 'at a towered field the release and its times are the release owner\'s (H202, 4-3-4 f)' }) : null;
  }
  return release !== undefined || releaseAt !== undefined ? holdProblem(args)
    : refuse('RELEASE_NOT_STATED', { detail: 'a field without an operating tower: REL, HFR or a release time (4-3-4)' });
}

/**
 * The typed code is one a controller never assigns (CODE_NOT_ASSIGNED, `lookups.neverAssignedWhy`, 5-2-3..5-2-6), or
 * is held by another ACTIVE flight (ADR 0175 §7, CODE_IN_USE; questions.md Q35). world-reads.js `codeHeldBy` answers
 * the holder of a bound code and null for a shared code, which no flight holds (`lookups.isSharedCode`,
 * us-special-codes.js SHARED_CODES).
 */
function codeProblem(code, ctx) {
  if (code === undefined) return null;
  const why = ctx.lookups.neverAssignedWhy(code);
  if (why !== null) return refuse('CODE_NOT_ASSIGNED', { detail: why });
  const holder = codeHeldBy(ctx.world, code, ctx.lookups);
  return holder === null || holder === ctx.subjectId ? null : refuse('CODE_IN_USE', { detail: `${code} is held by ${holder}` });
}

/** The code of a flight made without one (VFR, now cleared IFR): the one of its flight following, the one it was given here before, or a free one. */
function codeFor(fact, ctx) {
  const flight = subjectFlight(ctx);
  if (flight === null || flight.beacon) return null;
  return flight.facts.vfrService?.values.code ?? fact.values.code ?? ctx.lookups.freeCode?.() ?? null;
}

function clear(fact, args, ctx) {
  const bad = checkArgs(args, { optional: ['asFiled', 'route', 'limit', 'destination', 'depFreq', 'code', 'expectAlt', 'release', 'releaseAt',
    'voidAt', 'expectedDelay'] })
    ?? notFrom(fact, ['NONE', 'CLEARED'], 'clear');
  if (bad) return bad;
  const asFiled = args.asFiled === true;
  if (args.asFiled !== undefined && typeof args.asFiled !== 'boolean') return refuse('BAD_ARGS', { detail: 'asFiled is not a boolean' });
  if (asFiled === (args.route !== undefined)) return refuse('BAD_ARGS', { detail: 'a clearance is as filed or names a route, one of them' });
  const problem = (args.route !== undefined ? A.routeProblem(args.route, ctx.lookups) : null)
    ?? (args.limit !== undefined ? A.limitProblem(args.limit, ctx.lookups) : null)
    ?? (args.destination !== undefined ? A.destinationProblem(args.destination) : null)
    ?? A.detailProblem(args) ?? codeProblem(args.code, ctx) ?? A.timesProblem(args.releaseAt, args.voidAt, ctx.now) ?? releaseProblem(args, ctx);
  if (problem) return problem;
  const rel = args.release === 'HFR' ? 'HFR' : (args.release === 'REL' || args.releaseAt !== undefined ? 'REL' : null);
  const state = rel === 'HFR' ? 'HOLD_FOR_RELEASE' : (rel === 'REL' ? 'RELEASED' : 'CLEARED');
  return { state, values: { ...EMPTY, destination: args.destination ?? fact.values.destination, asFiled, route: args.route ?? null,
    limit: args.limit ?? null, depFreq: args.depFreq ?? null, code: args.code ?? codeFor(fact, ctx), expectAlt: args.expectAlt ?? null,
    release: rel, releaseAt: args.releaseAt ?? null, voidAt: args.voidAt ?? null, expectedDelay: args.expectedDelay ?? null } };
}

function limit(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['limit'], optional: ['destination'] })
    ?? notFrom(fact, ['CLEARED', 'HOLD_FOR_RELEASE', 'RELEASED', 'VOID_PASSED'], 'limit')
    ?? A.limitProblem(args.limit, ctx.lookups)
    ?? (args.destination !== undefined ? A.destinationProblem(args.destination) : null);
  if (bad) return bad;
  return { state: fact.state, values: { ...fact.values, limit: args.limit, destination: args.destination ?? fact.values.destination } };
}

/** CLEARED, or RELEASED by the standing release only (Q2): an owner's release is never taken back. */
function holdForRelease(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['runwayEnd'] }) ?? notFrom(fact, ['CLEARED', 'RELEASED'], 'holdForRelease')
    ?? (fact.state === 'RELEASED' && fact.values.standing !== true
      ? refuse('BAD_TRANSITION', { detail: 'released by its release owner, not by the standing release' }) : null);
  if (bad) return bad;
  if (!knownEnd(ctx.lookups, args.runwayEnd)) return refuse('BAD_ARGS', { detail: `unknown runway end ${args.runwayEnd}` });
  return { state: 'HOLD_FOR_RELEASE', values: { ...fact.values, release: null, releaseAt: null, voidAt: null, restrictions: null,
    runwayEnd: args.runwayEnd, expectedDelay: null, standing: false } };
}

/** `standing` is an effect's or the world's (row 12's AUTO); a controller's release is never the standing one (Q2). */
function standingProblem(args, ctx) {
  if (args.standing === undefined) return null;
  if (typeof args.standing !== 'boolean') return refuse('BAD_ARGS', { detail: 'standing is a boolean' });
  return ['effect', 'world'].includes(ctx.source) ? null : refuse('BAD_ARGS', { detail: 'the standing release is the switch\'s, not typed' });
}

/** A standing release names its runway end, and only a standing one does (R1 I1; H202). */
function standingEndProblem(args, ctx) {
  if (args.standing !== true) return args.runwayEnd === undefined ? null : refuse('BAD_ARGS', { detail: 'only the standing release names a runway end' });
  if (args.runwayEnd === undefined) return refuse('BAD_ARGS', { detail: 'the standing release names its runway end (H202)' });
  return knownEnd(ctx.lookups, args.runwayEnd) ? null : refuse('BAD_ARGS', { detail: `unknown runway end ${args.runwayEnd}` });
}

/** From RELEASED only to move a standing release to another end's standing one (row 12, R1 I1). */
const releasedFrom = (fact, args) => (fact.state === 'RELEASED' && fact.values.standing === true && args.standing === true
  ? null : notFrom(fact, ['CLEARED', 'HOLD_FOR_RELEASE', 'VOID_PASSED'], 'released'));

function released(fact, args, ctx) {
  const bad = checkArgs(args, { optional: ['at', 'voidAt', 'restrictions', 'standing', 'runwayEnd'] })
    ?? standingProblem(args, ctx)
    ?? standingEndProblem(args, ctx)
    ?? releasedFrom(fact, args)
    ?? A.timesProblem(args.at, args.voidAt, ctx.now)
    ?? (args.restrictions !== undefined && (typeof args.restrictions !== 'string' || !args.restrictions)
      ? refuse('BAD_ARGS', { detail: 'restrictions is not text' }) : null);
  if (bad) return bad;
  const standing = args.standing === true;
  return { state: 'RELEASED', values: { ...fact.values, release: 'REL', releaseAt: args.at ?? null, voidAt: args.voidAt ?? null,
    restrictions: args.restrictions ?? null, expectedDelay: null, standing, runwayEnd: standing ? args.runwayEnd : null } };
}

function holdRelease(fact, args) {
  const bad = checkArgs(args, { required: ['expectedDelay'] }) ?? notFrom(fact, ['HOLD_FOR_RELEASE'], 'holdRelease');
  if (bad) return bad;
  if (!Number.isInteger(args.expectedDelay) || args.expectedDelay < 0) return refuse('BAD_ARGS', { detail: 'expectedDelay is not minutes' });
  return { state: 'HOLD_FOR_RELEASE', values: { ...fact.values, expectedDelay: args.expectedDelay } };
}

function voidPassed(fact, args, ctx) {
  const bad = checkArgs(args, {}) ?? notFrom(fact, ['RELEASED'], 'voidPassed');
  if (bad) return bad;
  const { voidAt } = fact.values;
  if (voidAt === null || ctx.now < voidAt) return refuse('BAD_TRANSITION', { detail: 'the void time has not passed' });
  if (airborne(ctx)) return refuse('BAD_TRANSITION', { detail: 'airborne: a void time binds only on the ground' });
  return { state: 'VOID_PASSED', values: { ...fact.values, standing: false, runwayEnd: null } };
}

/** The release each state carries (DES §5.9: a stored state with values that contradict it stops start-up). */
function releaseOfState(state, v) {
  if (['NONE', 'CLEARED'].includes(state)) return v.release === null ? null : `release in ${state}`;
  if (state === 'HOLD_FOR_RELEASE') return v.release === 'HFR' || v.runwayEnd !== null ? null : 'HOLD_FOR_RELEASE names no HFR and no runway end';
  if (state === 'RELEASED' && v.release !== 'REL') return 'RELEASED without REL';
  if (state === 'RELEASED') return v.standing === (v.runwayEnd !== null) ? null : 'RELEASED names a runway end exactly while standing (R1 I1)';
  return v.release === 'REL' && v.voidAt !== null ? null : 'VOID_PASSED without a release and its void time';
}

function valuesProblem(state, v) {
  return firstProblem(keysProblem(v, KEYS),
    typeof v.asFiled === 'boolean' ? null : 'asFiled is not a boolean',
    typeof v.standing === 'boolean' ? null : 'standing is not a boolean',
    v.standing === true && state !== 'RELEASED' ? `standing release in ${state}` : null,
    v.route === null || (Array.isArray(v.route) && v.route.every(w => typeof w === 'string')) ? null : 'route is not a list of words',
    ...['limit', 'destination', 'depFreq', 'code', 'restrictions', 'runwayEnd'].map(k => textOrNull(k, v[k])),
    ...['expectAlt', 'releaseAt', 'voidAt', 'expectedDelay'].map(k => numberOrNull(k, v[k])),
    oneOfOrNull('release', v.release, RELEASES)) ?? releaseOfState(state, v);
}

module.exports = defineFact({
  name: 'clearance',
  states: STATES,
  initial: () => ({ state: 'NONE', values: { ...EMPTY } }),
  transitions: { clear, limit, holdForRelease, released, holdRelease, voidPassed },
  writers: {
    clear: { by: 'clearanceIssuer' },
    limit: { by: 'controlHolder' },
    holdForRelease: { by: 'world' },
    released: [{ by: 'releaseOwner' }, { by: 'world' }],
    holdRelease: { by: 'releaseOwner' },
    voidPassed: { by: 'world' },
  },
  cites: {
    clear: '4-2-1, 4-3-2, 3-9-3 a 1; the release at a field without an operating tower: 4-3-4 (the hold\'s delay b 2); a held code: ADR 0175 §7',
    limit: 'TBL 2-3-11 A, F; DES §5.2 lateral (divert)',
    holdForRelease: '4-3-4 b, H202; questions.md Q2 (a standing release taken back)',
    released: '4-3-4 a, c, f; the standing release names its end: 4-3-4 b, H202 (R1 I1)',
    holdRelease: '4-3-4 b 2',
    voidPassed: '4-3-4 f note',
  },
  pilot: {
    clear: 'FLIES', limit: 'FLIES',
    holdForRelease: 'NOTHING', voidPassed: 'NOTHING',
    released: 'CANNOT', holdRelease: 'CANNOT',
  },
  persist: { version: 1, check: ({ state, values }) => valuesProblem(state, values) },
});
