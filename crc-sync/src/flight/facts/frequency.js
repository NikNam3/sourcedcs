'use strict';

// Whose frequency the flight is on (docs/wip/DES-STATE-MODEL.md §5.2 frequency; H199, H205, H214; STATE-MODEL-PLAN-S1
// Task 7). `send` is a plain transition: along a route the engine turns the entry into the handoff request and applies
// it at the receiver's accept (H214, Task 13/14); here it only records the instruction. CONTACT → SENT until the
// receiver confirms the call; MONITOR → ON_FREQUENCY at once (2-1-17 e); STAYS (single-frequency approach, 4-7-3) →
// ON_FREQUENCY, nothing changes for the pilot. LOST on 7600 or no contact (2-1-17 c, 5-2-4).
// Military single-pilot jets: no frequency change airborne below 2,500 AGL, in a turn, after a high-altitude approach
// starts, or on a missed approach below the missed-approach altitude (4-7-4, 3-9-3 b 2; in an emergency also 10-1-7,
// stage 2); on the ground never (3-9-3: departure frequency before takeoff). Only what the track proves refuses (questions.md Q4 c).
// To a Position at a ship they do not apply: a jet comes down to her and changes over low, by the Navy's own procedures (CV NATOPS 5.13, 6.2).
// A controller's send is checked by effect row 13 instead (rows-handoff.js): along a route it is only the offer, which is
// no frequency change and goes now, the change waiting for the accept (M15); a plain send is refused there.
// Values: position | outside (exactly one once sent), mode, at (2-1-17 b 3: contact at a time, fix or altitude).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem, textOrNull, oneOfOrNull, firstProblem } = require('./values-check.js');
const { triggerProblem } = require('../control-triggers.js');
const { WHENS } = require('../route-pick.js');
const { subjectFlight, subjectTrack } = require('../read-subject.js');
const { isSinglePilotedJet } = require('./single-piloted.js');

const STATES = ['NONE', 'SENT', 'ON_FREQUENCY', 'LOST'];
const MODES = ['CONTACT', 'MONITOR', 'STAYS'];
const CAUSES = ['7600', 'noContact'];
const LOW_AGL_FT = 2500;

/** The `at` of a contact: one of atFix / atTime / atAltFt. */
function atProblem(at) {
  if (at === undefined) return null;
  const p = at !== null && typeof at === 'object' && !Object.hasOwn(at, 'onFinalNm') ? triggerProblem(at) : 'not a time, fix or altitude';
  return p ? refuse('BAD_ARGS', { detail: `at: ${p}` }) : null;
}

/** The track proves a military single-piloted jet may not change to `position` now. */
function restrictedChange(ctx, position) {
  if (position !== undefined && ctx.lookups.shipsOf(position).length > 0) return false;
  const { military, type } = subjectFlight(ctx)?.aircraft ?? {};
  if (military !== true || !isSinglePilotedJet(type)) return false;
  const tr = subjectTrack(ctx);
  if (!tr || tr.airborne !== true) return false;
  return (Number.isFinite(tr.aglFt) && tr.aglFt < LOW_AGL_FT) || tr.turning === true || tr.highAltApproach === true
    || tr.belowMissedAlt === true;
}

const restrictedRefusal = () => refuse('FREQ_CHANGE_RESTRICTED', { detail: 'military jet: low, turning, on a high-altitude or missed approach (4-7-4)' });

function send(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['mode'], optional: ['position', 'outside', 'at', 'when'] });
  if (bad) return bad;
  if ((args.position === undefined) === (args.outside === undefined)) return refuse('BAD_ARGS', { detail: 'a Position or an outside frequency, one of them' });
  if (!MODES.includes(args.mode)) return refuse('BAD_ARGS', { detail: `unknown mode ${args.mode}` });
  if (args.when !== undefined && !WHENS.includes(args.when)) return refuse('BAD_ARGS', { detail: `unknown when ${args.when}` });
  if (args.outside !== undefined && (typeof args.outside !== 'string' || !args.outside)) return refuse('BAD_ARGS', { detail: 'outside is not a name' });
  if (args.position !== undefined && !ctx.lookups.isPosition(args.position)) return refuse('UNKNOWN_POSITION', { detail: String(args.position) });
  const atBad = atProblem(args.at);
  if (atBad) return atBad;
  if (args.mode !== 'STAYS' && ctx.source !== 'controller' && restrictedChange(ctx, args.position)) return restrictedRefusal();
  return { state: args.mode === 'CONTACT' ? 'SENT' : 'ON_FREQUENCY',
    values: { position: args.position ?? null, outside: args.outside ?? null, mode: args.mode, at: args.at ?? null } };
}

/** An argument-free move from `from` to `state`, values kept. */
const step = (from, state) => (fact, args) => {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  return from.includes(fact.state) ? { state, values: fact.values } : refuse('BAD_TRANSITION', { detail: `${state} from ${fact.state}` });
};

function lost(fact, args) {
  const bad = checkArgs(args, { required: ['cause'] });
  if (bad) return bad;
  if (!CAUSES.includes(args.cause)) return refuse('BAD_ARGS', { detail: `unknown cause ${args.cause}` });
  return { state: 'LOST', values: fact.values };
}

/**
 * What each state carries (DES §5.9; final review 1 #6): never both a Position and an outside frequency; a mode exactly
 * when one is named; SENT is a CONTACT to one of them. ON_FREQUENCY and LOST may name none (lost from NONE, regained).
 */
function stateProblem(state, v) {
  const named = [v.position, v.outside].filter(x => x !== null).length;
  if (named > 1) return 'a Position and an outside frequency';
  if ((named === 1) !== (v.mode !== null)) return 'a mode without a receiver, or a receiver without a mode';
  if (state === 'NONE') return named === 0 ? null : 'NONE names a receiver';
  if (state === 'SENT') return named === 1 && v.mode === 'CONTACT' ? null : 'SENT is a CONTACT to a Position or an outside frequency';
  return null;
}

module.exports = defineFact({
  name: 'frequency',
  states: STATES,
  initial: () => ({ state: 'NONE', values: { position: null, outside: null, mode: null, at: null } }),
  transitions: { send, confirm: step(['SENT'], 'ON_FREQUENCY'), lost, regained: step(['LOST'], 'ON_FREQUENCY') },
  writers: {
    send: [{ by: 'controlHolder' }, { by: 'world' }],
    confirm: [{ by: 'frequencyAddressee' }, { by: 'world' }],
    lost: [{ by: 'controlHolder' }, { by: 'world' }],
    regained: { by: 'controlHolder' },
  },
  cites: {
    send: '2-1-17, 2-1-17 e; military: 4-7-4, 3-9-3 b 2; the world\'s after a combination ended: local (own-sectors.js)',
    confirm: '2-1-15 a 2; local (DES §5.8)',
    lost: '2-1-17 c, 5-2-4',
    regained: '10-4-4',
  },
  pilot: { send: ({ mode }) => (mode === 'STAYS' ? 'NOTHING' : 'SAYS'), confirm: 'NOTHING', lost: 'NOTHING', regained: 'NOTHING' },
  persist: {
    version: 1,
    check: ({ state, values: v }) => firstProblem(keysProblem(v, ['position', 'outside', 'mode', 'at']), textOrNull('position', v.position),
      textOrNull('outside', v.outside), oneOfOrNull('mode', v.mode, MODES), v.at === null ? null : triggerProblem(v.at))
      ?? stateProblem(state, v),
  },
});
