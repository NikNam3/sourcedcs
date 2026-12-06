'use strict';

// Effect rows on the airfield: after the touchdown, and leaving a landing clearance by a go-around or a missed approach
// (docs/wip/DES-STATE-MODEL.md §5.2 surface, plan, pattern, §5.3; STATE-MODEL-PLAN-S1 Task 13; questions.md Q15), and
// the go-around on an instrument approach that is its missed approach (ruling M19).

const { factOf, stateOf, factChange, input, row } = require('./kit.js');

const AGAIN = ['TOUCH_AND_GO', 'STOP_AND_GO', 'OPTION'];
// Approaches with no published missed approach to fly: the visual approach (P/CG GO AROUND: it overflies the runway and
// climbs to pattern altitude) and the contact approach (P/CG CONTACT APPROACH: it leaves the procedure by visual
// reference). Every other approach type of lateral-args.js is an instrument approach.
const NO_MISSED = ['VA', 'CT'];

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
];
