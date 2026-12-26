'use strict';

// speed: an assigned speed (docs/wip/DES-STATE-MODEL.md §5.2 speed; STATE-MODEL-PLAN-S1 Task 2; 7110.65 5-7).
//   NONE {}   ASSIGNED { kt, mach, mod, untilFinalNm }   one of kt (knots, 1-999) or mach (0 < mach < 10, e.g. 0.82), the other null;
//                                          mod '+' (or greater), '-' (or less) or null; untilFinalNm: the mile of the
//                                          final it ends at (5-7-1, 5-7-2; 5 or more, c 4), null: until told
// `reached` is that mile, the world's (world-feed/track-events.js).
// `clear` is the effects' kind (5-7-1 e: "Approach clearances or climb via/descend via clearances cancel any previously
// assigned speeds" unless restated, 5-7-1 d), written by the world only. `assign` is refused (5-7-1 c, "do not assign speed
// adjustment to aircraft"):
//   c 3  in a holding pattern: the subject's lateral is HOLDING (SPEED_IN_HOLDING)
//   c 4  "inside the final approach fix on final or a point 5 miles from the runway, whichever is closer to the runway":
//        the track's finalNm(end) to the runway end of the cleared approach is at or inside min(fafNm(end), 5), where
//        fafNm is the FAF's distance from that threshold (directory geometry; null: unknown, the 5 NM point alone).
//        SPEED_INSIDE_5NM, its detail naming the point that bound it (STATE-MODEL-PLAN-S2 S10; questions.md Q7). Without
//        a cleared approach or a track there is nothing to measure and no refusal (stage 1 questions.md Q4 c).
// Still deferred: c 1 (at or above FL390 without the pilot's consent): no consent is entered yet; c 2 ("executing a
// published high altitude instrument approach procedure"): no high-altitude approach data yet (the track view's
// `highAltApproach` answers null until a source fills it; mid review R1 M7a).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { subjectFact, subjectTrack } = require('../read-subject.js');
const { keysProblem } = require('./values-check.js');

const ctl = { by: 'controlHolder' };
const MODS = ['+', '-', null];
const INSIDE_NM = 5;
const UNTIL_MOST_NM = 60;

const isKt = (n) => Number.isInteger(n) && n >= 1 && n <= 999;
const isMach = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 10;

const isUntil = (n) => Number.isInteger(n) && n >= INSIDE_NM && n <= UNTIL_MOST_NM;

/** The runway end of the subject's cleared approach, or null. */
function approachEnd(ctx) {
  const lateral = subjectFact(ctx, 'lateral');
  const approach = lateral && lateral.values ? lateral.values.approach : null;
  return approach && typeof approach.runwayEnd === 'string' ? approach.runwayEnd : null;
}

/** The FAF's distance from `end`'s threshold, or null (no track view of it, or unknown). */
function fafNm(track, end) {
  const nm = typeof track.fafNm === 'function' ? track.fafNm(end) : null;
  return typeof nm === 'number' && Number.isFinite(nm) ? nm : null;
}

/** 5-7-1 c 4: SPEED_INSIDE_5NM at or inside the FAF or 5 NM, whichever is closer to the runway, else null. */
function insideFinal(ctx) {
  const end = approachEnd(ctx);
  const track = end ? subjectTrack(ctx) : null;
  const nm = track && typeof track.finalNm === 'function' ? track.finalNm(end) : null;
  if (typeof nm !== 'number') return null;
  const faf = fafNm(track, end);
  const limit = Math.min(faf ?? INSIDE_NM, INSIDE_NM);
  if (nm > limit) return null;
  const point = faf !== null && faf < INSIDE_NM ? `the FAF ${faf} NM out` : `${INSIDE_NM} NM`;
  return refuse('SPEED_INSIDE_5NM', { detail: `${nm} NM from ${end}, inside ${point} (5-7-1 c 4)` });
}

/** 5-7-1 c 3: SPEED_IN_HOLDING while the subject holds, else null. */
function inHolding(ctx) {
  const lateral = subjectFact(ctx, 'lateral');
  return lateral && lateral.state === 'HOLDING' ? refuse('SPEED_IN_HOLDING', { detail: 'in a holding pattern (5-7-1 c 3)' }) : null;
}

function assign(fact, args, ctx) {
  const bad = checkArgs(args, { optional: ['kt', 'mach', 'mod', 'untilFinalNm'] });
  if (bad) return bad;
  const kt = args.kt ?? null;
  const mach = args.mach ?? null;
  const mod = args.mod ?? null;
  const untilFinalNm = args.untilFinalNm ?? null;
  if ((kt === null) === (mach === null)) return refuse('BAD_ARGS', { detail: 'one of kt or mach' });
  if (kt !== null && !isKt(kt)) return refuse('BAD_ARGS', { detail: 'kt is 1-999' });
  if (mach !== null && !isMach(mach)) return refuse('BAD_ARGS', { detail: 'mach' });
  if (!MODS.includes(mod)) return refuse('BAD_ARGS', { detail: `mod ${mod}` });
  if (untilFinalNm !== null && !isUntil(untilFinalNm)) return refuse('BAD_ARGS', { detail: `until ${INSIDE_NM} to ${UNTIL_MOST_NM} miles final` });
  return inHolding(ctx) || insideFinal(ctx) || { state: 'ASSIGNED', values: { kt, mach, mod, untilFinalNm } };
}

/** ASSIGNED -> NONE, no args (resume normal speed by the controller, cancelled by an effect). */
function toNone(fact, args) {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  if (fact.state !== 'ASSIGNED') return refuse('BAD_TRANSITION', { detail: 'no speed assigned' });
  return { state: 'NONE', values: {} };
}

function check({ state, values: v }) {
  if (state === 'NONE') return keysProblem(v, []);
  const missing = keysProblem(v, ['kt', 'mach', 'mod', 'untilFinalNm']);
  if (missing) return missing;
  if ((v.kt === null) === (v.mach === null)) return 'one of kt or mach';
  if (v.kt !== null && !isKt(v.kt)) return 'kt';
  if (v.mach !== null && !isMach(v.mach)) return 'mach';
  if (v.untilFinalNm !== null && !isUntil(v.untilFinalNm)) return 'untilFinalNm';
  return MODS.includes(v.mod) ? null : 'mod';
}

module.exports = defineFact({
  name: 'speed',
  states: ['NONE', 'ASSIGNED'],
  initial: () => ({ state: 'NONE', values: {} }),
  transitions: { assign, resume: toNone, clear: toNone, reached: toNone },
  writers: { assign: ctl, resume: ctl, clear: { by: 'world' }, reached: { by: 'world' } },
  cites: {
    assign: '5-7-1, 5-7-2; 5-7-1 c 3 (not in holding), c 4 (not inside the FAF or 5 NM)',
    resume: '5-7-4',
    clear: '5-7-1 e (cancelled by an approach or climb/descend via clearance unless restated, 5-7-1 d)',
    reached: '5-7-1 (until the mile of the final it was assigned to)',
  },
  pilot: { assign: 'FLIES', resume: 'FLIES', clear: 'FLIES', reached: 'FLIES' },
  persist: {
    version: 2,
    check,
    migrate: { 1: (s) => (s.state === 'ASSIGNED' ? { ...s, values: { ...s.values, untilFinalNm: null } } : s) },
  },
});
