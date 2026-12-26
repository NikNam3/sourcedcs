'use strict';

// The flight rules (docs/wip/DES-STATE-MODEL.md §5.2 rules; STATE-MODEL-PLAN-S1 Task 4): VFR, SVFR or IFR. No default:
// a flight is made with its rules (initialNeeds). SVFR only inside a surface area below 10,000 MSL (7-5-1); IFR ends by
// the pilot's cancel (AIM 5-1-15) or at the overhead's initial point (3-10-12 d); SVFR ends on a climb to VFR (7-5-6,
// the typed VFR) or on leaving the surface area, where SVFR alone exists (14 CFR 91.157, the world).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem } = require('./values-check.js');
const { subjectTrack } = require('../read-subject.js');

const STATES = ['VFR', 'SVFR', 'IFR'];
/** vfr's reason -> the state it ends. */
const VFR_FROM = Object.freeze({ cancel: 'IFR', initial: 'IFR', climbToVfr: 'SVFR', leftSurfaceArea: 'SVFR' });
const SVFR_CEILING_FT = 10000;

const to = (state) => ({ state, values: {} });

/** The track proves the flight is outside a surface area or at/above 10,000 MSL (no track proves nothing, Q4 c). */
function outsideSvfrArea(ctx) {
  const track = subjectTrack(ctx);
  if (!track) return false;
  return track.inSurfaceArea === false || (Number.isFinite(track.altFt) && track.altFt >= SVFR_CEILING_FT);
}

module.exports = defineFact({
  name: 'rules',
  states: STATES,
  initialNeeds: ['rules'],
  initial: ({ rules }) => to(rules),
  transitions: {
    ifr(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      return fact.state === 'IFR' ? refuse('BAD_TRANSITION', { detail: 'already IFR' }) : to('IFR');
    },
    svfr(fact, args, ctx) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.state !== 'VFR') return refuse('BAD_TRANSITION', { detail: `SVFR from ${fact.state}` });
      if (outsideSvfrArea(ctx)) return refuse('SVFR_OUTSIDE_SURFACE_AREA', { detail: 'only inside a surface area below 10,000 MSL (7-5-1)' });
      return to('SVFR');
    },
    vfr(fact, args) {
      const bad = checkArgs(args, { required: ['reason'] });
      if (bad) return bad;
      if (!Object.hasOwn(VFR_FROM, args.reason)) return refuse('BAD_ARGS', { detail: `unknown reason ${args.reason}` });
      if (fact.state !== VFR_FROM[args.reason]) return refuse('BAD_TRANSITION', { detail: `${args.reason} from ${fact.state}` });
      return to('VFR');
    },
  },
  writers: {
    ifr: [{ by: 'clearanceIssuer' }, { by: 'world' }],
    svfr: { by: 'controlHolder' },
    vfr: [{ by: 'controlHolder' }, { by: 'world' }],
  },
  cites: {
    ifr: '4-2-8',
    svfr: '7-5-1',
    vfr: 'cancel: AIM 5-1-15; initial: 3-10-12 d, AIM 5-4-27; climbToVfr: 7-5-6; leftSurfaceArea: 14 CFR 91.157',
  },
  pilot: { ifr: 'NOTHING', svfr: 'CANNOT', vfr: 'CANNOT' },
  persist: { version: 1, check: (next) => keysProblem(next.values, []) },
});
