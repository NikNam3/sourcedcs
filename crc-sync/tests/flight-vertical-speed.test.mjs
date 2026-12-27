// The vertical and speed facts (STATE-MODEL-PLAN-S1 Task 2; docs/wip/DES-STATE-MODEL.md §5.2 vertical, speed) and
// their grammars. Altitudes are hundreds of feet (120 = 12,000 ft / FL120). Rulings: questions.md Q4 (re-entry, strict
// args, a track-based refusal needs a track), Q6 (vfrClimb 7-1-2 a, 7-1-1), Q7 (what a new altitude clears).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { grammarTable, withFlight } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const vertical = require('../src/flight/facts/vertical.js');
const speed = require('../src/flight/facts/speed.js');
const verticalGrammar = require('../src/flight/grammar/vertical.js');
const speedGrammar = require('../src/flight/grammar/speed.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');
const { hhmmToMs } = require('../src/flight/grammar/time.js');

const V = (over = {}) => ({ alt: null, lo: null, hi: null, crossings: [], expectAlt: null, expectAt: null, ...over });
const TARSU_AT = { fix: 'TARSU', alt: 100, mode: 'AT' };
const KEMER_AOA = { fix: 'KEMER', alt: 80, mode: 'AT_OR_ABOVE' };

const IFR = withFlight({ rules: { state: 'IFR' } });
const VFR = withFlight({ rules: { state: 'VFR' } });
const PARKED = withFlight({ surface: { state: 'PARKED' } });
const track = (over) => fixtureLookups({ track: () => ({ airborne: true, altFt: 9000, aglFt: 8000, turning: false,
  finalNm: () => null, passed: () => false, inClassA: false, inSurfaceArea: false, highAltApproach: false,
  belowMissedAlt: false, ...over }) });
const IFR_CLASS_A = { ...IFR, lookups: track({ inClassA: true }) };
const IFR_BELOW_A = { ...IFR, lookups: track({ inClassA: false }) };

test('vertical and speed are registered, start where the spec says, and name their writers', () => {
  assert.equal(FLIGHT_FACTS.vertical, vertical);
  assert.equal(FLIGHT_FACTS.speed, speed);
  assert.deepEqual(vertical.initial(), { state: 'ASSIGNED', values: V() });
  assert.deepEqual(speed.initial(), { state: 'NONE', values: {} });
  for (const kind of Object.keys(vertical.transitions)) assert.deepEqual(vertical.writers[kind], { by: 'controlHolder' }, kind);
  assert.deepEqual(speed.writers.assign, { by: 'controlHolder' });
  assert.deepEqual(speed.writers.resume, { by: 'controlHolder' });
  assert.deepEqual(speed.writers.clear, { by: 'world' });
});

test('vertical transitions', (t) => factTable(t, vertical, [
  // maintain
  ['4-3-2 e (a bare maintain cancels SID/STAR restrictions)', ['CLIMB_VIA', V({ alt: 230 })], 'maintain', { alt: 120 },
    ['ASSIGNED', { alt: 120, lo: null, hi: null }]],
  ['4-5-7 note ("maintain" alone cancels previously issued altitude restrictions; Q7)', ['ASSIGNED', V({ alt: 120, crossings: [TARSU_AT] })],
    'maintain', { alt: 150 }, ['ASSIGNED', { alt: 150, crossings: [] }]],
  ['4-3-2 e 3 (the expected altitude stays while it is not reached)', ['ASSIGNED', V({ alt: 50, expectAlt: 350 })], 'maintain', { alt: 100 },
    ['ASSIGNED', { alt: 100, expectAlt: 350 }]],
  ...[230, 240].map(alt => ['4-3-2 e 3 (assigned it, or past it: nothing is expected any more)',
    ['ASSIGNED', V({ alt: 60, expectAlt: 230, expectAt: { afterDepartureMin: 10 } })], 'maintain', { alt }, ['ASSIGNED', { alt, expectAlt: null, expectAt: null }]]),
  ['4-3-2 e 3 (with no altitude yet it is above)', ['ASSIGNED', V({ expectAlt: 230 })], 'maintain', { alt: 230 }, ['ASSIGNED', { expectAlt: null }]],
  ['4-3-2 e 3 (on the way down: still above it)', ['ASSIGNED', V({ alt: 240, expectAlt: 110 })], 'maintain', { alt: 200 }, ['ASSIGNED', { expectAlt: 110 }]],
  ['4-3-2 e 3 (on the way down: past it)', ['ASSIGNED', V({ alt: 240, expectAlt: 110 })], 'maintain', { alt: 100 }, ['ASSIGNED', { expectAlt: null }]],
  ['4-3-2 e 3 (no altitude assigned: where it flies says which way)', ['ASSIGNED', V({ expectAlt: 50 })], 'maintain', { alt: 70 }, ['ASSIGNED', { expectAlt: 50 }], IFR_BELOW_A],
  ['4-3-2 e 3 (a block with it inside)', ['ASSIGNED', V({ alt: 60, expectAlt: 230 })], 'block', { lo: 220, hi: 240 }, ['BLOCK', { expectAlt: null }]],
  ['4-3-2 e 3 (a via clearance to no altitude)', ['ASSIGNED', V({ alt: 60, expectAlt: 230 })], 'climbVia', {}, ['CLIMB_VIA', { expectAlt: 230 }]],
  ['4-3-2 e (re-entry with args is a new instruction; Q4 a)', ['ASSIGNED', V({ alt: 120 })], 'maintain', { alt: 120 }, ['ASSIGNED', { alt: 120 }]],
  ['4-5-7 (an amended altitude ends pilot\'s discretion; Q7)', ['PILOT_DISCRETION', V({ alt: 50 })], 'maintain', { alt: 80 }, ['ASSIGNED', { alt: 80 }]],
  ['4-3-2 e (BLOCK to maintain clears the block)', ['BLOCK', V({ lo: 120, hi: 150 })], 'maintain', { alt: 130 }, ['ASSIGNED', { alt: 130, lo: null, hi: null }]],
  ['4-3-2 e (altitude 0 is no altitude)', ['ASSIGNED', V()], 'maintain', { alt: 0 }, 'BAD_ARGS'],
  ['4-3-2 e (altitude above 999 hundreds)', ['ASSIGNED', V()], 'maintain', { alt: 1000 }, 'BAD_ARGS'],
  ['4-3-2 e (altitude is a whole number)', ['ASSIGNED', V()], 'maintain', { alt: '120' }, 'BAD_ARGS'],
  ['4-3-2 e (altitude missing)', ['ASSIGNED', V()], 'maintain', {}, 'BAD_ARGS'],
  ['4-3-2 e (unknown arg key; Q4 b)', ['ASSIGNED', V()], 'maintain', { alt: 120, foo: 1 }, 'BAD_ARGS'],
  // block
  ['P/CG BLOCK ALTITUDE', ['ASSIGNED', V({ alt: 100, crossings: [TARSU_AT] })], 'block', { lo: 120, hi: 150 },
    ['BLOCK', { alt: null, lo: 120, hi: 150, crossings: [] }]],
  ['P/CG BLOCK ALTITUDE (lo = hi)', ['ASSIGNED', V()], 'block', { lo: 150, hi: 150 }, 'BAD_ARGS'],
  ['P/CG BLOCK ALTITUDE (lo > hi)', ['ASSIGNED', V()], 'block', { lo: 160, hi: 150 }, 'BAD_ARGS'],
  // cruise
  ['P/CG CRUISE', ['ASSIGNED', V({ alt: 50 })], 'cruise', { alt: 90 }, ['CRUISE', { alt: 90, crossings: [] }]],
  // climbVia / descendVia
  ['4-3-2 (climb via SID, no top altitude)', ['ASSIGNED', V({ alt: 50, crossings: [TARSU_AT] })], 'climbVia', {},
    ['CLIMB_VIA', { alt: null, crossings: [] }]],
  ['4-3-2 (climb via SID except maintain)', ['ASSIGNED', V()], 'climbVia', { alt: 230 }, ['CLIMB_VIA', { alt: 230 }]],
  ['5-7-1 (speed restated with the via clearance; Q4 b)', ['ASSIGNED', V()], 'climbVia', { alt: 230, speedRestated: true },
    ['CLIMB_VIA', { alt: 230 }]],
  ['5-7-1 (speedRestated is a boolean)', ['ASSIGNED', V()], 'climbVia', { speedRestated: 'yes' }, 'BAD_ARGS'],
  ['4-3-2, 4-5-7 h (a bare SID on CLIMB_VIA changes nothing; Q4 a)', ['CLIMB_VIA', V()], 'climbVia', {}, 'BAD_TRANSITION'],
  ['4-3-2, 4-5-7 h (a bare SID still clears crossings: a new instruction)', ['CLIMB_VIA', V({ crossings: [TARSU_AT] })], 'climbVia', {},
    ['CLIMB_VIA', { crossings: [] }]],
  ['4-3-2, 4-5-7 h (a bare STAR on DESCEND_VIA changes nothing; Q4 a)', ['DESCEND_VIA', V()], 'descendVia', {}, 'BAD_TRANSITION'],
  ['4-5-7 h (descend via STAR)', ['CRUISE', V({ alt: 350 })], 'descendVia', { alt: 110 }, ['DESCEND_VIA', { alt: 110 }]],
  ['4-5-7 h (descend via STAR, bottom altitude out of range)', ['CRUISE', V()], 'descendVia', { alt: -1 }, 'BAD_ARGS'],
  // otp
  ['7-3-1, AIM 5-5-13', ['ASSIGNED', V({ alt: 90, crossings: [TARSU_AT] })], 'otp', {}, ['VFR_ON_TOP', { alt: null, crossings: [] }], IFR],
  ['7-3-1, AIM 5-5-13 (at or above)', ['ASSIGNED', V({ alt: 90 })], 'otp', { alt: 85 }, ['VFR_ON_TOP', { alt: 85 }], IFR_BELOW_A],
  ['7-3-1 (a bare OTP on VFR_ON_TOP changes nothing; Q4 a)', ['VFR_ON_TOP', V()], 'otp', {}, 'BAD_TRANSITION', IFR],
  ['7-3-1 (only an IFR flight)', ['ASSIGNED', V()], 'otp', {}, 'OTP_NOT_IFR', VFR],
  ['7-3-1 (rules unknown: not shown IFR)', ['ASSIGNED', V()], 'otp', {}, 'OTP_NOT_IFR'],
  ['7-1-1 (never in Class A)', ['ASSIGNED', V()], 'otp', {}, 'OTP_CLASS_A', IFR_CLASS_A],
  // vfrClimb
  ['7-1-2 a (VFR climb/descent on an IFR flight\'s request)', ['ASSIGNED', V({ alt: 90, crossings: [KEMER_AOA] })], 'vfrClimb', { alt: 120 },
    ['VFR_CLIMB_DESCENT', { alt: 120, crossings: [] }], IFR],
  ['7-1-2 a (from ASSIGNED only)', ['CRUISE', V({ alt: 90 })], 'vfrClimb', { alt: 120 }, 'BAD_TRANSITION', IFR],
  ['7-1-2 a (only an IFR flight)', ['ASSIGNED', V()], 'vfrClimb', { alt: 120 }, 'OTP_NOT_IFR', VFR],
  ['7-1-1 (no VFR clearance in Class A)', ['ASSIGNED', V()], 'vfrClimb', { alt: 120 }, 'OTP_CLASS_A', IFR_CLASS_A],
  ['7-1-2 a (the limit is required)', ['ASSIGNED', V()], 'vfrClimb', {}, 'BAD_ARGS', IFR],
  // pd
  ['4-5-7 b-e, TBL 2-3-11 PD', ['ASSIGNED', V({ alt: 240, crossings: [TARSU_AT] })], 'pd', { alt: 50 },
    ['PILOT_DISCRETION', { alt: 50, crossings: [] }]],
  // restrict
  ['4-5-7', ['ASSIGNED', V({ alt: 100 })], 'restrict', { fix: 'TARSU', alt: 100, mode: 'AT_OR_ABOVE' },
    ['ASSIGNED', { alt: 100, crossings: [{ fix: 'TARSU', alt: 100, mode: 'AT_OR_ABOVE' }] }]],
  ['4-5-7 (a second fix adds)', ['CLIMB_VIA', V({ crossings: [TARSU_AT] })], 'restrict', KEMER_AOA,
    ['CLIMB_VIA', { crossings: [TARSU_AT, KEMER_AOA] }]],
  ['4-5-7 (the same fix and mode is amended)', ['ASSIGNED', V({ crossings: [KEMER_AOA] })], 'restrict', { fix: 'KEMER', alt: 90, mode: 'AT_OR_ABOVE' },
    ['ASSIGNED', { crossings: [{ fix: 'KEMER', alt: 90, mode: 'AT_OR_ABOVE' }] }]],
  ['4-5-7 (at or above and at or below make a window)', ['ASSIGNED', V({ crossings: [KEMER_AOA] })], 'restrict', { fix: 'KEMER', alt: 120, mode: 'AT_OR_BELOW' },
    ['ASSIGNED', { crossings: [KEMER_AOA, { fix: 'KEMER', alt: 120, mode: 'AT_OR_BELOW' }] }]],
  ['4-5-7 (AT replaces every restriction at its fix)', ['ASSIGNED', V({ crossings: [KEMER_AOA, TARSU_AT] })], 'restrict', { fix: 'KEMER', alt: 100, mode: 'AT' },
    ['ASSIGNED', { crossings: [TARSU_AT, { fix: 'KEMER', alt: 100, mode: 'AT' }] }]],
  ['4-5-7 (unknown fix)', ['ASSIGNED', V()], 'restrict', { fix: 'NOWHERE', alt: 100, mode: 'AT' }, 'UNKNOWN_FIX'],
  ['4-5-7 (unknown mode)', ['ASSIGNED', V()], 'restrict', { fix: 'TARSU', alt: 100, mode: 'ABOUT' }, 'BAD_ARGS'],
  // expect
  ['4-3-2 e 3', ['ASSIGNED', V({ alt: 50 })], 'expect', { alt: 350 }, ['ASSIGNED', { alt: 50, expectAlt: 350, expectAt: null }]],
  ['4-3-2 e 3 (ten minutes after departure)', ['CLIMB_VIA', V()], 'expect', { alt: 350, at: { afterDepartureMin: 10 } },
    ['CLIMB_VIA', { expectAlt: 350, expectAt: { afterDepartureMin: 10 } }]],
  ['4-3-2 e 3 (at a fix)', ['BLOCK', V({ lo: 120, hi: 150 })], 'expect', { alt: 350, at: { atFix: 'TARSU' } },
    ['BLOCK', { lo: 120, hi: 150, expectAlt: 350, expectAt: { atFix: 'TARSU' } }]],
  ['4-3-2 e 3 (an altitude is not a time or fix)', ['ASSIGNED', V()], 'expect', { alt: 350, at: { atAltFt: 12000 } }, 'BAD_ARGS'],
  ['4-3-2 e 3 (unknown fix)', ['ASSIGNED', V()], 'expect', { alt: 350, at: { atFix: 'NOWHERE' } }, 'UNKNOWN_FIX'],
  ['local (no longer expected)', ['ASSIGNED', V({ alt: 220, expectAlt: 230, expectAt: { afterDepartureMin: 10 } })], 'expectOver', {},
    ['ASSIGNED', { alt: 220, expectAlt: null, expectAt: null }]],
  ['local (nothing expected)', ['ASSIGNED', V({ alt: 220 })], 'expectOver', {}, 'BAD_TRANSITION'],
]));

// A flight cleared for the ILS 05 at LTAG, and a track `nm` miles out on final for it.
const onFinal = (nm) => ({
  ...withFlight({ lateral: { state: 'APPROACH_CLEARED', values: { approach: { type: 'ILS', runwayEnd: 'LTAG/05' } } } }),
  lookups: track({ finalNm: (end) => (end === 'LTAG/05' ? nm : null) }),
});
const notCleared = { ...withFlight({ lateral: { state: 'VECTORED', values: { approach: null } } }), lookups: track({ finalNm: () => 3 }) };
const S = (over) => ({ kt: null, mach: null, mod: null, untilFinalNm: null, ...over });

test('speed transitions', (t) => factTable(t, speed, [
  ['5-7-1, 5-7-2', ['NONE', {}], 'assign', { kt: 250 }, ['ASSIGNED', S({ kt: 250 })]],
  ['5-7-2 (or greater)', ['NONE', {}], 'assign', { kt: 250, mod: '+' }, ['ASSIGNED', S({ kt: 250, mod: '+' })]],
  ['5-7-2 (Mach)', ['NONE', {}], 'assign', { mach: 0.82, mod: '-' }, ['ASSIGNED', S({ mach: 0.82, mod: '-' })]],
  ['5-7-1 (a new speed replaces the old; Q4 a)', ['ASSIGNED', S({ kt: 250 })], 'assign', { kt: 210 }, ['ASSIGNED', S({ kt: 210 })]],
  ['5-7-1 (until a mile of the final)', ['NONE', {}], 'assign', { kt: 180, untilFinalNm: 5 }, ['ASSIGNED', S({ kt: 180, untilFinalNm: 5 })]],
  ['5-7-1 c 4 (not until inside 5 NM)', ['NONE', {}], 'assign', { kt: 180, untilFinalNm: 4 }, 'BAD_ARGS'],
  ['5-7-1 (there)', ['ASSIGNED', S({ kt: 180, untilFinalNm: 5 })], 'reached', {}, ['NONE', {}]],
  ['5-7-2 (one of knots or Mach)', ['NONE', {}], 'assign', { kt: 250, mach: 0.8 }, 'BAD_ARGS'],
  ['5-7-2 (neither knots nor Mach)', ['NONE', {}], 'assign', { mod: '+' }, 'BAD_ARGS'],
  ['5-7-2 (zero knots)', ['NONE', {}], 'assign', { kt: 0 }, 'BAD_ARGS'],
  ['5-7-2 (unknown modifier)', ['NONE', {}], 'assign', { kt: 250, mod: '=' }, 'BAD_ARGS'],
  ['5-7-1 c 4 (inside 5 NM of the cleared runway)', ['NONE', {}], 'assign', { kt: 160 }, 'SPEED_INSIDE_5NM', onFinal(4)],
  ['5-7-1 c 4 (at 5 NM)', ['ASSIGNED', S({ kt: 180 })], 'assign', { kt: 160 }, 'SPEED_INSIDE_5NM', onFinal(5)],
  ['5-7-1 c 4 (outside 5 NM)', ['NONE', {}], 'assign', { kt: 160 }, ['ASSIGNED', S({ kt: 160 })], onFinal(6)],
  ['5-7-1 c 4 (no track: unknown never refuses; Q4 c)', ['NONE', {}], 'assign', { kt: 160 }, ['ASSIGNED', S({ kt: 160 })],
    withFlight({ lateral: { state: 'APPROACH_CLEARED', values: { approach: { type: 'ILS', runwayEnd: 'LTAG/05' } } } })],
  ['5-7-1 c 4 (no approach cleared: no runway to measure from)', ['NONE', {}], 'assign', { kt: 160 }, ['ASSIGNED', S({ kt: 160 })], notCleared],
  ['5-7-4', ['ASSIGNED', S({ kt: 250 })], 'resume', {}, ['NONE', {}]],
  ['5-7-4 (nothing to resume)', ['NONE', {}], 'resume', {}, 'BAD_TRANSITION'],
  ['5-7-1 (cancelled by approach clearance / via clearance unless restated)', ['ASSIGNED', S({ mach: 0.8 })], 'clear', {}, ['NONE', {}]],
  ['5-7-1 (nothing to cancel)', ['NONE', {}], 'clear', {}, 'BAD_TRANSITION'],
  ['5-7-1 (clear takes no args)', ['ASSIGNED', S({ kt: 250 })], 'clear', { kt: 1 }, 'BAD_ARGS'],
]));

const NOW = 20_000 * 86_400_000 + 12 * 3_600_000;   // a UTC day at 12:00

test('vertical grammar', (t) => grammarTable(t, verticalGrammar, [
  ['4-3-2 e', '120', { kind: 'maintain', args: { alt: 120 } }],
  ['4-3-2 e', '050', { kind: 'maintain', args: { alt: 50 } }],
  ['4-3-2 e', '120 TARSU', 'BAD_ARGS'],
  ['P/CG BLOCK ALTITUDE', '120B150', { kind: 'block', args: { lo: 120, hi: 150 } }],
  ['P/CG CRUISE', 'CRZ 090', { kind: 'cruise', args: { alt: 90 } }],
  ['4-3-2, 4-5-7 h', 'SID', { kind: 'climbVia', args: {} }],
  ['4-3-2, 4-5-7 h', 'SID 230', { kind: 'climbVia', args: { alt: 230 } }],
  ['4-3-2, 4-5-7 h', 'STAR', { kind: 'descendVia', args: {} }],
  ['4-3-2, 4-5-7 h', 'STAR 110', { kind: 'descendVia', args: { alt: 110 } }],
  ['TBL 2-3-12 OTP', 'OTP', { kind: 'otp', args: {} }],
  ['TBL 2-3-12 OTP', 'OTP 085', { kind: 'otp', args: { alt: 85 } }],
  ['local', 'VFRC 100', { kind: 'vfrClimb', args: { alt: 100 } }],
  ['TBL 2-3-11 PD', 'PD 050', { kind: 'pd', args: { alt: 50 } }],
  ['local', '120A @TARSU', { kind: 'restrict', args: { fix: 'TARSU', alt: 120, mode: 'AT_OR_ABOVE' } }],
  ['local', '120b @tarsu', { kind: 'restrict', args: { fix: 'TARSU', alt: 120, mode: 'AT_OR_BELOW' } }],
  ['local', '080 @KEMER', { kind: 'restrict', args: { fix: 'KEMER', alt: 80, mode: 'AT' } }],
  ['local', '120A', 'BAD_ARGS'],
  ['local (STARS and ERAM take three digits; a shorter number is a runway)', '60', 'BAD_ARGS'],
  ['local', '6A', 'BAD_ARGS'],
  ['local', '120 @NOWHERE', 'UNKNOWN_FIX'],
  ['local (a fix is crossed, not a time)', '120 @1230', 'BAD_ARGS'],
  ['local', '120 @TARSU X', 'BAD_ARGS'],
  ['TBL 2-3-11 PD', 'PD', 'BAD_ARGS'],
  ['TBL 2-3-11 PD', 'PD 5000', 'BAD_ARGS'],
  ['local', 'E', 'BAD_ARGS'],
  ['local (only an altitude can be expected)', 'E ILS', 'BAD_ARGS'],
  ['local', 'E 350', { kind: 'expect', args: { alt: 350 } }],
  ['local', 'E 350 10M', { kind: 'expect', args: { alt: 350, at: { afterDepartureMin: 10 } } }],
  ['local', 'E 350 @TARSU', { kind: 'expect', args: { alt: 350, at: { atFix: 'TARSU' } } }],
  ['local', 'E 350 @1230', { kind: 'expect', args: { alt: 350, at: { atTime: hhmmToMs('1230', NOW) } } }, { now: NOW }],
  ['local', 'E 350 @120', 'BAD_ARGS'],
  ['local', 'E 350 @NOWHERE', 'UNKNOWN_FIX'],
  ['local', 'E 350 0M', 'BAD_ARGS'],
  ['local', 'E 350 10M X', 'BAD_ARGS'],
  ['4-3-2 e 3 (before departure it needs a time or fix)', 'E 350', { kind: 'expect', args: { alt: 350, at: { afterDepartureMin: 10 } } }, PARKED],
  ['4-3-2 e 3 (the one typed stays)', 'E 350 @TARSU', { kind: 'expect', args: { alt: 350, at: { atFix: 'TARSU' } } }, PARKED],
  ['local', 'X E', { kind: 'expectOver', args: {} }],
  ['local', 'X E 350', 'BAD_ARGS'],
  ['7-7-5', 'X ALT', { kind: 'resumeVfr', args: {} }],
]));

test('speed grammar', (t) => grammarTable(t, speedGrammar, [
  ['5-7-2', 'S250', { kind: 'assign', args: { kt: 250, mod: null } }],
  ['5-7-2', 'S250+', { kind: 'assign', args: { kt: 250, mod: '+' } }],
  ['5-7-2', 's210-', { kind: 'assign', args: { kt: 210, mod: '-' } }],
  ['local', 'M82', { kind: 'assign', args: { mach: 0.82, mod: null } }],
  ['local', 'M78-', { kind: 'assign', args: { mach: 0.78, mod: '-' } }],
  ['local', 'X S', { kind: 'resume', args: {} }],
  ['5-7-2', 'S250 TARSU', 'BAD_ARGS'],
  ['5-7-1', 'S180 @5', { kind: 'assign', args: { kt: 180, mod: null, untilFinalNm: 5 } }],
  ['5-7-1', 'S250+ @10', { kind: 'assign', args: { kt: 250, mod: '+', untilFinalNm: 10 } }],
  ['5-7-1', 'S250 @KEMER', 'BAD_ARGS'],
  ['5-7-1', 'S250 @10 060', 'BAD_ARGS'],
  ['local', 'X S NOW', 'BAD_ARGS'],
]));

test('a one- or two-digit altitude is refused with the three digits it takes', () => {
  assert.deepEqual(verticalGrammar.parse(['60'], IFR), { refusal: 'BAD_ARGS', detail: 'altitude in three digits: 060' });
  assert.deepEqual(verticalGrammar.parse(['6A'], IFR), { refusal: 'BAD_ARGS', detail: 'altitude in three digits: 006A' });
});

// 5-12-3 "BEGIN DESCENT" on a PAR approach: the glidepath, not an altitude, is the reference (ADR 0190)
const onApproach = (type) => withFlight({ lateral: { state: 'APPROACH_CLEARED', values: { approach: { type, runwayEnd: 'LTAG/05' } } } });
test('beginDescent: GLIDEPATH from a PA approach only; an altitude leaves it (5-12-3)', (t) => factTable(t, vertical, [
  ['5-12-3', ['ASSIGNED', V({ alt: 30, crossings: [TARSU_AT], expectAlt: 50 })], 'beginDescent', {}, ['GLIDEPATH', V()], onApproach('PA')],
  ['5-12-3', ['CLIMB_VIA', V({ alt: 30 })], 'beginDescent', {}, ['GLIDEPATH', V()], onApproach('PA')],
  ['5-12-3 (a PAR approach\'s: an ILS has no BEGIN DESCENT)', ['ASSIGNED', V({ alt: 30 })], 'beginDescent', {}, 'BAD_TRANSITION', onApproach('ILS')],
  ['5-12-3 (in section 12, Precision Approach Radar: not a surveillance approach)', ['ASSIGNED', V({ alt: 30 })], 'beginDescent', {}, 'BAD_TRANSITION', onApproach('SA')],
  ['5-12-3 (no approach)', ['ASSIGNED', V({ alt: 30 })], 'beginDescent', {}, 'BAD_TRANSITION', withFlight({ lateral: { state: 'VECTORED', values: {} } })],
  ['5-12-3', ['GLIDEPATH', V()], 'beginDescent', {}, 'BAD_TRANSITION', onApproach('PA')],
  ['5-12-3', ['ASSIGNED', V({ alt: 30 })], 'beginDescent', { alt: 20 }, 'BAD_ARGS', onApproach('PA')],
  ['5-10-14, 5-10-11 (the missed approach\'s altitude leaves the glidepath)', ['GLIDEPATH', V()], 'maintain', { alt: 40 }, ['ASSIGNED', V({ alt: 40 })], onApproach('PA')],
  ['5-12-3 (on the glidepath no altitude is expected)', ['GLIDEPATH', V()], 'expect', { alt: 40 }, 'BAD_TRANSITION', onApproach('PA')],
  ['5-12-3 (on the glidepath no altitude is crossed)', ['GLIDEPATH', V()], 'restrict', { fix: 'TARSU', alt: 100, mode: 'AT' }, 'BAD_TRANSITION', onApproach('PA')],
]));

test('beginDescent: the word BD, the writer, the stored shape', () => {
  assert.deepEqual(verticalGrammar.parse(['BD'], {}), { kind: 'beginDescent', args: {} });
  assert.equal(verticalGrammar.parse(['BD', '030'], {}).refusal, 'BAD_ARGS');
  assert.equal(vertical.cites.beginDescent, '5-12-3');
  assert.equal(vertical.persist.check({ state: 'GLIDEPATH', values: V() }), null);
  assert.notEqual(vertical.persist.check({ state: 'GLIDEPATH', values: V({ alt: 30 }) }), null);
});

test('a speed stored before it could end by itself has no such mile', () => {
  assert.deepEqual(speed.persist.migrate[1]({ state: 'ASSIGNED', values: { kt: 250, mach: null, mod: null } }).values, S({ kt: 250 }));
  assert.deepEqual(speed.persist.migrate[1]({ state: 'NONE', values: {} }), { state: 'NONE', values: {} });
});
