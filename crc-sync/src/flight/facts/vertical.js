'use strict';

// vertical: the altitude a flight is cleared to (docs/wip/DES-STATE-MODEL.md §5.2 vertical; STATE-MODEL-PLAN-S1 Task 2).
// Altitudes are hundreds of feet (120 = 12,000 ft / FL120), 1-999.
//   values { alt, lo, hi, crossings: [{ fix, alt, mode }], expectAlt, expectAt }
//   alt        the assigned altitude (ASSIGNED, CRUISE, PILOT_DISCRETION, VFR_CLIMB_DESCENT), the top/bottom of a via
//              clearance or the VFR-on-top floor (null when none was given); null in BLOCK, which has lo and hi
//   crossings  crossing restrictions (4-5-7), mode AT | AT_OR_ABOVE | AT_OR_BELOW
//   expectAlt  "expect (altitude) (time or fix)" (4-3-2 e 3); expectAt { atFix } | { atTime } | { afterDepartureMin }
// GLIDEPATH (beginDescent, 5-12-3 "BEGIN DESCENT"): on a PAR approach the glidepath is the reference from then on, not
// an altitude, so every value is empty; any altitude assignment leaves it (a missed approach's). Only while the lateral
// fact is APPROACH_CLEARED with a PA approach (ADR 0190).
// Rulings (questions.md): every altitude-assigning kind empties `crossings` ("maintain (altitude)" alone cancels
// previously issued altitude restrictions, 4-3-2 e note, 4-5-7 note) and keeps `expectAlt` until it is assigned or passed
// (Q7 as amended by H301); speed is another fact
// and untouched (4-5-7 note: speed restrictions stay). `otp` and `vfrClimb` need the subject's rules fact IFR (a flight
// whose rules are not shown IFR is refused) and a track proving Class A refuses them (7-1-1; no track, no refusal: Q4 c).
// A kind given no args that would change nothing (SID on a CLIMB_VIA with no top and no crossings) is BAD_TRANSITION
// (Q4 a: an argument-free re-entry is not a new instruction).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { subjectFact, subjectTrack, assignedLevel, subjectLevel } = require('../read-subject.js');
const { keysProblem, sameValues } = require('./values-check.js');

const STATES = ['ASSIGNED', 'BLOCK', 'CRUISE', 'CLIMB_VIA', 'DESCEND_VIA', 'VFR_ON_TOP', 'VFR_CLIMB_DESCENT', 'PILOT_DISCRETION', 'GLIDEPATH'];
const MODES = ['AT', 'AT_OR_ABOVE', 'AT_OR_BELOW'];
const KEYS = ['alt', 'lo', 'hi', 'crossings', 'expectAlt', 'expectAt'];
const ctl = { by: 'controlHolder' };

const isAlt = (n) => Number.isInteger(n) && n >= 1 && n <= 999;
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** A BAD_ARGS for each named key that is given and not an altitude, or null. */
function badAlts(args, keys) {
  for (const k of keys) {
    if (args[k] !== undefined && !isAlt(args[k])) return refuse('BAD_ARGS', { detail: `${k} is not an altitude (1-999 hundreds of feet)` });
  }
  return null;
}

const GROUND_LEVEL = Object.freeze({ lo: 0, hi: 0 });
const NOTHING_EXPECTED = Object.freeze({ expectAlt: null, expectAt: null });

/** Whether `to` is the expected altitude or beyond it, seen from where the flight was: up or down. */
function reaches(expected, from, to) {
  if (expected === null || to === null) return false;
  return from.lo > expected ? to.lo <= expected : to.hi >= expected;
}

/** A new altitude: the state, the altitude (or the block), crossings emptied; nothing is expected any more once it is reached. */
function assign(fact, state, { alt = null, lo = null, hi = null }, ctx) {
  const done = reaches(fact.values.expectAlt, subjectLevel(ctx, fact) ?? GROUND_LEVEL, assignedLevel({ alt, lo, hi }));
  return { state, values: { ...fact.values, alt, lo, hi, crossings: [], ...(done ? NOTHING_EXPECTED : {}) } };
}

/** Why the subject may not get a VFR clearance (7-1-1, 7-1-2 a, 7-3-1), or null. */
function vfrRefusal(ctx) {
  const rules = subjectFact(ctx, 'rules');
  if (!rules || rules.state !== 'IFR') return refuse('OTP_NOT_IFR', { detail: `rules ${rules ? rules.state : 'unknown'}` });
  const track = subjectTrack(ctx);
  if (track && track.inClassA === true) return refuse('OTP_CLASS_A');
  return null;
}

/** An altitude-assigning kind: `required`/`optional` altitude keys, the state it goes to, an extra check. */
function altitudeKind(state, { required = [], optional = [], from = null, check = null }) {
  return (fact, args, ctx) => {
    const bad = checkArgs(args, { required, optional }) || badAlts(args, [...required, ...optional].filter(k => k !== 'speedRestated'));
    if (bad) return bad;
    if (args.speedRestated !== undefined && typeof args.speedRestated !== 'boolean') return refuse('BAD_ARGS', { detail: 'speedRestated is not a boolean' });
    if (from && !from.includes(fact.state)) return refuse('BAD_TRANSITION', { detail: `${fact.state} -> ${state}` });
    const refusal = check ? check(args, ctx) : null;
    if (refusal) return refusal;
    const next = assign(fact, state, args, ctx);
    // Q4 a: an entry with no args that changes nothing (SID on CLIMB_VIA, OTP on VFR_ON_TOP) is not a new instruction
    if (Object.keys(args).length === 0 && next.state === fact.state && sameValues(next.values, fact.values)) {
      return refuse('BAD_TRANSITION', { detail: `already ${state}` });
    }
    return next;
  };
}

function block(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['lo', 'hi'] }) || badAlts(args, ['lo', 'hi']);
  if (bad) return bad;
  if (args.lo >= args.hi) return refuse('BAD_ARGS', { detail: 'block: lo must be below hi' });
  return assign(fact, 'BLOCK', args, ctx);
}

// The glidepath carries no altitude (see the head), so neither an expected altitude nor a crossing is added to it.
const onGlidepath = () => refuse('BAD_TRANSITION', { detail: 'on the glidepath (5-12-3): an altitude leaves it first' });

/** A crossing replaces those at its fix with the same mode, and an AT replaces (or is replaced by) any at its fix. */
function restrict(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['fix', 'alt', 'mode'] }) || badAlts(args, ['alt']);
  if (bad) return bad;
  if (!MODES.includes(args.mode)) return refuse('BAD_ARGS', { detail: `mode ${args.mode}` });
  if (typeof args.fix !== 'string' || !ctx.lookups.isFix(args.fix)) return refuse('UNKNOWN_FIX', { detail: String(args.fix) });
  if (fact.state === 'GLIDEPATH') return onGlidepath();
  const kept = fact.values.crossings.filter(c => c.fix !== args.fix
    || (c.mode !== args.mode && c.mode !== 'AT' && args.mode !== 'AT'));
  return { state: fact.state, values: { ...fact.values, crossings: [...kept, { fix: args.fix, alt: args.alt, mode: args.mode }] } };
}

/** Why `at` is not an expect time or fix: a BAD_ARGS, an UNKNOWN_FIX (with lookups), or null. */
function atRefusal(at, lookups) {
  if (!isPlain(at) || Object.keys(at).length !== 1) return refuse('BAD_ARGS', { detail: 'at is one of atFix, atTime, afterDepartureMin' });
  if (Object.hasOwn(at, 'atTime')) return Number.isFinite(at.atTime) ? null : refuse('BAD_ARGS', { detail: 'atTime' });
  if (Object.hasOwn(at, 'afterDepartureMin')) {
    return Number.isInteger(at.afterDepartureMin) && at.afterDepartureMin >= 1 ? null : refuse('BAD_ARGS', { detail: 'afterDepartureMin' });
  }
  if (!Object.hasOwn(at, 'atFix') || typeof at.atFix !== 'string' || !at.atFix) return refuse('BAD_ARGS', { detail: 'at is one of atFix, atTime, afterDepartureMin' });
  return !lookups || lookups.isFix(at.atFix) ? null : refuse('UNKNOWN_FIX', { detail: at.atFix });
}

function expect(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['alt'], optional: ['at'] }) || badAlts(args, ['alt'])
    || (args.at === undefined ? null : atRefusal(args.at, ctx.lookups));
  if (bad) return bad;
  if (fact.state === 'GLIDEPATH') return onGlidepath();
  return { state: fact.state, values: { ...fact.values, expectAlt: args.alt, expectAt: args.at ?? null } };
}

function expectOver(fact, args) {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  if (fact.values.expectAlt === null) return refuse('BAD_TRANSITION', { detail: 'no altitude expected' });
  return { state: fact.state, values: { ...fact.values, ...NOTHING_EXPECTED } };
}

/** RESUME APPROPRIATE VFR ALTITUDES (7-7-5): a VFR flight picks its own again. An IFR flight always has one. */
function resumeVfr(fact, args, ctx) {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  const rules = subjectFact(ctx, 'rules')?.state;
  if (rules !== 'VFR') return refuse('BAD_TRANSITION', { detail: `a VFR flight's altitude is its own, this one is ${rules ?? 'unknown'}` });
  const next = { state: 'ASSIGNED', values: { alt: null, lo: null, hi: null, crossings: [], ...NOTHING_EXPECTED } };
  return next.state === fact.state && sameValues(next.values, fact.values) ? refuse('BAD_TRANSITION', { detail: 'no altitude assigned' }) : next;
}

/** BEGIN DESCENT on a PAR approach (5-12-3; see the head). */
function beginDescent(fact, args, ctx) {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  const lateral = subjectFact(ctx, 'lateral');
  if (lateral?.state !== 'APPROACH_CLEARED' || lateral.values.approach?.type !== 'PA') {
    return refuse('BAD_TRANSITION', { detail: 'begin descent is a PAR approach\'s (5-12-3): PA <runway> first' });
  }
  if (fact.state === 'GLIDEPATH') return refuse('BAD_TRANSITION', { detail: 'already GLIDEPATH' });
  return { state: 'GLIDEPATH', values: { ...fact.values, alt: null, lo: null, hi: null, crossings: [], ...NOTHING_EXPECTED } };
}

/** The stored shape (DES §5.9): every key, each of its type, a block only in BLOCK. */
function check({ state, values: v }) {
  const keys = keysProblem(v, KEYS);
  if (keys) return keys;
  if (v.alt !== null && !isAlt(v.alt)) return 'alt';
  if (state === 'BLOCK') {
    if (v.alt !== null || !isAlt(v.lo) || !isAlt(v.hi) || v.lo >= v.hi) return 'BLOCK has lo < hi and no alt';
  } else if (v.lo !== null || v.hi !== null) return `lo/hi outside BLOCK (${state})`;
  if (!Array.isArray(v.crossings)) return 'crossings';
  for (const c of v.crossings) {
    if (!isPlain(c) || typeof c.fix !== 'string' || !isAlt(c.alt) || !MODES.includes(c.mode) || Object.keys(c).length !== 3) return 'crossing';
  }
  if (state === 'GLIDEPATH' && (v.alt !== null || v.crossings.length > 0 || v.expectAlt !== null)) return 'GLIDEPATH carries no altitude';
  if (v.expectAlt !== null && !isAlt(v.expectAlt)) return 'expectAlt';
  if (v.expectAt !== null && atRefusal(v.expectAt, null)) return 'expectAt';
  return null;
}

module.exports = defineFact({
  name: 'vertical',
  states: STATES,
  initial: () => ({ state: 'ASSIGNED', values: { alt: null, lo: null, hi: null, crossings: [], expectAlt: null, expectAt: null } }),
  transitions: {
    maintain: altitudeKind('ASSIGNED', { required: ['alt'] }),
    block,
    cruise: altitudeKind('CRUISE', { required: ['alt'] }),
    climbVia: altitudeKind('CLIMB_VIA', { optional: ['alt', 'speedRestated'] }),
    descendVia: altitudeKind('DESCEND_VIA', { optional: ['alt', 'speedRestated'] }),
    otp: altitudeKind('VFR_ON_TOP', { optional: ['alt'], check: (args, ctx) => vfrRefusal(ctx) }),
    vfrClimb: altitudeKind('VFR_CLIMB_DESCENT', { required: ['alt'], from: ['ASSIGNED'], check: (args, ctx) => vfrRefusal(ctx) }),
    pd: altitudeKind('PILOT_DISCRETION', { required: ['alt'] }),
    restrict,
    expect,
    expectOver,
    resumeVfr,
    beginDescent,
  },
  writers: { maintain: ctl, block: ctl, cruise: ctl, climbVia: ctl, descendVia: ctl, otp: ctl, vfrClimb: ctl, pd: ctl, restrict: ctl, expect: ctl, expectOver: ctl, resumeVfr: ctl, beginDescent: ctl },
  cites: {
    maintain: '4-3-2 e (a bare maintain cancels SID/STAR restrictions; 4-5-7 note)',
    block: 'P/CG BLOCK ALTITUDE',
    cruise: 'P/CG CRUISE',
    climbVia: '4-3-2, 4-5-7 h',
    descendVia: '4-3-2, 4-5-7 h',
    otp: '7-3-1, AIM 5-5-13; 7-1-1 (not in Class A)',
    vfrClimb: '7-1-2 a; 7-1-1 (not in Class A)',
    pd: '4-5-7 b-e, TBL 2-3-11 PD',
    restrict: '4-5-7',
    expect: '4-3-2 e 3',
    expectOver: 'local',
    resumeVfr: '7-7-5 (RESUME APPROPRIATE VFR ALTITUDES)',
    beginDescent: '5-12-3',
  },
  pilot: {
    maintain: 'FLIES', block: 'FLIES', cruise: 'FLIES', pd: 'FLIES', restrict: 'FLIES',
    expect: 'SAYS',
    expectOver: 'NOTHING',
    climbVia: 'CANNOT', descendVia: 'CANNOT', otp: 'CANNOT', vfrClimb: 'CANNOT', resumeVfr: 'CANNOT', beginDescent: 'CANNOT',
  },
  persist: { version: 1, check },
});
