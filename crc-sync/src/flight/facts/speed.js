'use strict';

// speed: an assigned speed (docs/wip/DES-STATE-MODEL.md §5.2 speed; STATE-MODEL-PLAN-S1 Task 2; 7110.65 5-7).
//   NONE {}   ASSIGNED { kt, mach, mod }   one of kt (knots, 1-999) or mach (0 < mach < 10, e.g. 0.82), the other null;
//                                          mod '+' (or greater), '-' (or less) or null
// `clear` is the effects' kind (approach clearance, climb/descend via: 5-7-1 "cancel any previously assigned speeds"
// unless restated), written by the world only. `assign` is refused inside 5 NM of the runway end of the subject's cleared
// approach (5-7-1 d), measured by the track; without a cleared approach or a track there is nothing to measure and no
// refusal (questions.md Q4 c). Known gap (mid review finding 5, for stage 2): 5-7-1 bars a speed "inside the final
// approach fix on final or a point 5 miles from the runway, whichever is closer to the runway", so a FAF inside 5 NM
// needs the track's FAF distance; and it also bars speeds in a holding pattern and at or above FL390 without pilot
// consent, which have no refusal code yet.

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { subjectFact, subjectTrack } = require('../read-subject.js');
const { keysProblem } = require('./values-check.js');

const ctl = { by: 'controlHolder' };
const MODS = ['+', '-', null];
const INSIDE_NM = 5;

const isKt = (n) => Number.isInteger(n) && n >= 1 && n <= 999;
const isMach = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 10;

/** The runway end of the subject's cleared approach, or null. */
function approachEnd(ctx) {
  const lateral = subjectFact(ctx, 'lateral');
  const approach = lateral && lateral.values ? lateral.values.approach : null;
  return approach && typeof approach.runwayEnd === 'string' ? approach.runwayEnd : null;
}

function insideFinal(ctx) {
  const end = approachEnd(ctx);
  const track = end ? subjectTrack(ctx) : null;
  const nm = track && typeof track.finalNm === 'function' ? track.finalNm(end) : null;
  return typeof nm === 'number' && nm <= INSIDE_NM ? refuse('SPEED_INSIDE_5NM', { detail: `${nm} NM from ${end}` }) : null;
}

function assign(fact, args, ctx) {
  const bad = checkArgs(args, { optional: ['kt', 'mach', 'mod'] });
  if (bad) return bad;
  const kt = args.kt ?? null;
  const mach = args.mach ?? null;
  const mod = args.mod ?? null;
  if ((kt === null) === (mach === null)) return refuse('BAD_ARGS', { detail: 'one of kt or mach' });
  if (kt !== null && !isKt(kt)) return refuse('BAD_ARGS', { detail: 'kt is 1-999' });
  if (mach !== null && !isMach(mach)) return refuse('BAD_ARGS', { detail: 'mach' });
  if (!MODS.includes(mod)) return refuse('BAD_ARGS', { detail: `mod ${mod}` });
  return insideFinal(ctx) || { state: 'ASSIGNED', values: { kt, mach, mod } };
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
  const missing = keysProblem(v, ['kt', 'mach', 'mod']);
  if (missing) return missing;
  if ((v.kt === null) === (v.mach === null)) return 'one of kt or mach';
  if (v.kt !== null && !isKt(v.kt)) return 'kt';
  if (v.mach !== null && !isMach(v.mach)) return 'mach';
  return MODS.includes(v.mod) ? null : 'mod';
}

module.exports = defineFact({
  name: 'speed',
  states: ['NONE', 'ASSIGNED'],
  initial: () => ({ state: 'NONE', values: {} }),
  transitions: { assign, resume: toNone, clear: toNone },
  writers: { assign: ctl, resume: ctl, clear: { by: 'world' } },
  cites: {
    assign: '5-7-1, 5-7-2; 5-7-1 d (not inside 5 NM)',
    resume: '5-7-4',
    clear: '5-7-1 (cancelled by approach clearance / via clearance unless restated)',
  },
  persist: { version: 1, check },
});
