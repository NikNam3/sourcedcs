'use strict';

// runwayUse, a place fact of one runway end (`<ICAO>/<end>`, V26-PLAN-4A, ADR 0189): how the end is used, and the
// approach in use to it. The ATIS says it (7110.65 2-9-3 e, f: the approaches in use and the landing runways, the
// departure runways when they differ); the runway change (stage 4) is runwayStatus's OPEN -> SUSPENDED_INSPECTION
// followed by a `set` here on the new end, so it needs no machine of its own.
//   NONE        not in use
//   ARRIVALS    landing runway; `approach` the approach in use to it, or null (visual)
//   DEPARTURES  departure runway only; no approach
//   BOTH        landing and departure runway
// Kinds: `set`, by the runway owner (the tower selects the runway, 3-5-1; the approach control's word on the approach
// reaches it by landline: the system holds only the result), and `fromWind`, by the world, with no approach,
// `use` as the facility file's windUse says (BOTH without), for the ends the world picks into the wind once a mission (flight-runtime/runway-from-wind.js).
// Rules across places, for every source: an end goes into use only on an OPEN runway (RUNWAY_NOT_OPEN, runwayStatus of
// its pavement), and never while another end of the same pavement is in use (OPPOSITE_END_IN_USE). Taking an end out
// of use is always allowed. world-reads.js runwayUseOf / endsInUse read it.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { APPROACH_TYPES } = require('../lateral-args.js');
const { runwayStatusOf, runwayUseOf } = require('../../world-reads.js');

const STATES = ['NONE', 'ARRIVALS', 'DEPARTURES', 'BOTH'];
const WIND_USES = STATES.filter(s => s !== 'NONE');
const TAKES_APPROACH = ['ARRIVALS', 'BOTH'];
const CITE = '3-5-1; 2-9-3 e, f';

/** The cross-place rules (see the head) for putting this end into `use`, or null. */
function placeProblem(use, ctx) {
  if (use === 'NONE') return null;
  const end = ctx.subjectId;
  const status = runwayStatusOf(ctx.world, end);
  if (status !== null && status !== 'OPEN') return refuse('RUNWAY_NOT_OPEN', { detail: `${end}: ${status} (3-3-2)` });
  const other = ctx.lookups.runwayEnds(end).find(e => e !== end && (runwayUseOf(ctx.world, e)?.use ?? 'NONE') !== 'NONE');
  return other ? refuse('OPPOSITE_END_IN_USE', { detail: `${other} is in use: take it out of use first` }) : null;
}

function set(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['use'], optional: ['approach'] });
  if (bad) return bad;
  if (!STATES.includes(args.use)) return refuse('BAD_ARGS', { detail: `unknown use ${args.use}` });
  const approach = args.approach ?? null;
  if (approach !== null && !TAKES_APPROACH.includes(args.use)) return refuse('BAD_ARGS', { detail: `no approach to an end used for ${args.use}` });
  if (approach !== null && !APPROACH_TYPES.includes(approach)) return refuse('BAD_ARGS', { detail: `approach type ${approach}` });
  return placeProblem(args.use, ctx) ?? { state: args.use, values: { approach } };
}

function fromWind(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['use'] });
  if (bad) return bad;
  if (!WIND_USES.includes(args.use)) return refuse('BAD_ARGS', { detail: `unknown use ${args.use}` });
  return placeProblem(args.use, ctx) ?? { state: args.use, values: { approach: null } };
}

module.exports = defineFact({
  name: 'runwayUse',
  placeKinds: ['runwayEnd'],
  states: STATES,
  initial: () => ({ state: 'NONE', values: { approach: null } }),
  transitions: { set, fromWind },
  writers: { set: { by: 'runwayOwner' }, fromWind: { by: 'world' } },
  cites: { set: CITE, fromWind: '3-5-1 a' },
  persist: {
    version: 1,
    check(next) {
      const keys = Object.keys(next.values);
      if (keys.length !== 1 || keys[0] !== 'approach') return 'runwayUse carries exactly { approach }';
      const { approach } = next.values;
      if (approach === null) return null;
      if (!APPROACH_TYPES.includes(approach)) return `unknown approach ${approach}`;
      return TAKES_APPROACH.includes(next.state) ? null : `no approach to an end used for ${next.state}`;
    },
  },
});
