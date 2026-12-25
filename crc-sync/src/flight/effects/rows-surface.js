'use strict';

// Effect rows on the airfield: after the touchdown, and leaving a landing clearance by a go-around or a missed approach
// (docs/wip/DES-STATE-MODEL.md §5.2 surface, plan, pattern, §5.3; STATE-MODEL-PLAN-S1 Task 13; questions.md Q15), and
// the go-around on an instrument approach that is its missed approach (ruling M19), and the end of the record when the
// flight parks after a landing (STATE-MODEL-PLAN-S2 Task 2, questions.md Q42 b), and the climb-out behind the threshold.

const { factOf, stateOf, factChange, input, row } = require('./kit.js');
const { endDerived } = require('../engine/end.js');

const AGAIN = ['TOUCH_AND_GO', 'STOP_AND_GO', 'OPTION'];
// Approaches with no published missed approach to fly: the visual approach (P/CG GO AROUND: it overflies the runway and
// climbs to pattern altitude) and the contact approach (P/CG CONTACT APPROACH: it leaves the procedure by visual
// reference). Every other approach type of lateral-args.js is an instrument approach.
const NO_MISSED = ['VA', 'CT'];

/** The surface a `park` left was the flight's way in: LANDED, or taxiing (holding short) since it landed (Q42). */
const afterLanding = (from) => from.state === 'LANDED' || from.values.afterLanding === true;

/** surface `airborne` when the flight is still CLEARED_TO_LAND (Q15: otherwise every later LUAW is a conflict). */
const offTheRunway = (c, world) => (stateOf(world, c.subjectId, 'surface') === 'CLEARED_TO_LAND'
  ? [input(c.subjectId, 'surface', 'airborne')] : []);

module.exports = [
  // 3-8-2: after a touch-and-go (stop-and-go, option) the arrival is a departure again.
  row('5', '3-8-2', (c, world) => (
    factChange(c, 'surface', ['landed']) && AGAIN.includes(c.to.values.landingType)
      && stateOf(world, c.subjectId, 'pattern') !== 'DEPARTING' ? [input(c.subjectId, 'pattern', 'depart')] : [])),

  // DES §5.2 plan: "CLOSED on landing at a towered field" (a full stop; the field of the runway it landed on).
  row('6', 'DES §5.2 plan', (c, world, ctx) => {
    if (!factChange(c, 'surface', ['landed']) || c.to.values.landingType !== 'FULL_STOP') return [];
    const end = c.to.values.runwayEnd;
    const field = end ? ctx.lookups.fieldOf(end) : null;
    return field !== null && ctx.lookups.towered(field) === true && stateOf(world, c.subjectId, 'plan') === 'ACTIVE'
      ? [input(c.subjectId, 'plan', 'close')] : [];
  }),

  // 3-8-1: down for a full stop, the landing sequence is complete; and an arrival that missed its approach is in none.
  row('38', '3-8-1', (c, world) => {
    const pattern = stateOf(world, c.subjectId, 'pattern');
    const isDown = factChange(c, 'surface', ['landed']) && c.to.values.landingType === 'FULL_STOP' && pattern !== 'NONE';
    return isDown || (factChange(c, 'lateral', ['missed']) && pattern === 'INBOUND') ? [input(c.subjectId, 'pattern', 'leave')] : [];
  }),

  // P/CG GO AROUND, 3-8-1: a go-around leaves the landing clearance (Q15).
  row('23', 'P/CG GO AROUND, 3-8-1', (c, world) => (factChange(c, 'pattern', ['goAround']) ? offTheRunway(c, world) : [])),

  // AIM 5-4-21, P/CG MISSED APPROACH: so does a missed approach (an IFR arrival has no pattern, Q15).
  row('24', 'AIM 5-4-21, P/CG MISSED APPROACH', (c, world) => (factChange(c, 'lateral', ['missed']) ? offTheRunway(c, world) : [])),

  // P/CG GO AROUND (ruling M19): "A pilot on an IFR flight plan making an instrument approach should execute the
  // published missed approach procedure or proceed as instructed by ATC"; ATC's instructions are the next entry. The
  // controller's or the world's go-around alike; only from APPROACH_CLEARED (Q28).
  row('27', 'P/CG GO AROUND; M19', (c, world) => {
    if (!factChange(c, 'pattern', ['goAround'])) return [];
    const lateral = factOf(world, c.subjectId, 'lateral');
    const type = lateral?.values?.approach?.type;
    return lateral && lateral.state === 'APPROACH_CLEARED' && typeof type === 'string' && !NO_MISSED.includes(type)
      ? [input(c.subjectId, 'lateral', 'missed')] : [];
  }),

  // local (DES §5.1 life: "landed and parked"; Q42 b, ruled by the supervisor): parking after a landing ends the record,
  // reason PARKED, the controller's PRK and the world's park alike; undo (S7) covers a slip. A departure taxiing back to
  // the ramp keeps its record. 7110.65 does not say when a strip is removed (2-3-1: strip handling is local).
  row('29', 'local (DES §5.1 life); Q42', (c, world) => (factChange(c, 'surface', ['park']) && afterLanding(c.from)
    ? endDerived(world, c.subjectId, 'PARKED') : [])),

  // 4-8-12: past the threshold a low approach or touch-and-go is a departure, and flies its climb-out instructions. The
  // controller's or the world's `airborne` says so; the one a go-around or missed approach causes (rows 23, 24) does not.
  row('37', '4-8-12', (c, world) => {
    if (!factChange(c, 'surface', ['airborne']) || c.input?.source === 'effect') return [];
    const lateral = factOf(world, c.subjectId, 'lateral');
    return lateral?.state === 'APPROACH_CLEARED' && lateral.values.instruction?.kind === 'climbOut'
      ? [input(c.subjectId, 'lateral', 'flyClimbOut')] : [];
  }),
];
