'use strict';

// checkRunway: the LUAW and landing-clearance rules of a facility without a safety logic system (ours), checked over
// the other flights before a controller's runway entry is applied (docs/wip/DES-STATE-MODEL.md §5.2 surface;
// STATE-MODEL-PLAN-S1 Task 13; 7110.65 3-9-4, 3-10-5, 3-10-10, read 2026-12-06 in docs/wip/state-model-audit/faa.md).
// "The same runway" is the pavement: every end lookups.runwayEnds(E) names (questions.md Q27). Only ACTIVE flights
// other than the subject count.
//   luaw E      LUAW_CONFLICT        another flight cleared to land (any landing type) on the runway (3-9-4)
//               LUAW_NOT_VISIBLE     its intersection is one luawRules(E).notVisible names (3-9-4), any time
//               LUAW_NIGHT_INTERSECTION  an intersection at night not in luawRules(E).nightIntersections (3-9-4)
//               SECOND_LUAW          another flight in LUAW on the runway: by day only with a Position of role
//                                    LOCAL_ASSIST of this field staffed, at night never (3-9-4; 7210.3 local assist)
//   land E      LOW_APPROACH_OVER_LUAW  an altitude-restricted low approach over a flight in LUAW or cleared for
//                                    takeoff (3-10-10)
//               LANDING_CONFLICT     another flight in LUAW on the runway (3-10-5, 3-9-4; a flight cleared to LUAW is
//                                    in LUAW at once, so "taxiing to LUAW" is covered)
//   takeoff E   NOT_RELEASED         the flight's own clearance is HOLD_FOR_RELEASE or VOID_PASSED: the IFR departure
//                                    clearance "is not valid until a release time or additional instructions have
//                                    been received" (P/CG HOLD FOR RELEASE), and void if not off by the void time
//                                    (4-3-4 f); ruling M18. NONE (VFR), CLEARED and RELEASED pass
//               LOW_APPROACH_OVER_LUAW  under a flight cleared for an altitude-restricted low approach (3-10-10 "or a
//                                    departing aircraft")
// Daylight is lookups.daylight(field, ctx.now); anything but DAY (night, or unknown) is night: the refusal is the side
// that never guesses (ADR 0172 §6). An end the lookups do not know passes here; the transition refuses it.

const { refuse } = require('../refusal.js');
const { ROLES } = require('../../efsp/authority/roles.js');

const KINDS = ['luaw', 'land', 'takeoff'];

/** The ACTIVE flights other than `subjectId` whose surface is in `states` on one of `ends`. */
function onRunway(world, subjectId, ends, states, pick = () => true) {
  return Object.values(world.flights).filter(fl => fl.id !== subjectId && fl.life && fl.life.state === 'ACTIVE'
    && fl.facts.surface && states.includes(fl.facts.surface.state) && ends.includes(fl.facts.surface.values.runwayEnd)
    && pick(fl.facts.surface.values));
}

const names = (flights) => flights.map(fl => fl.callsign).join(', ');
const restricted = (v) => v.landingType === 'LOW_APPROACH' && v.restrictedLowApproach === true;

/** A Position of role LOCAL_ASSIST working `field` is staffed (7210.3 local assist / local monitor). */
function assistStaffed(lookups, field) {
  return lookups.positionsWithRole(ROLES.LOCAL_ASSIST).some(p => lookups.fieldsOf(p).includes(field) && lookups.staffed(p) === true);
}

function checkLuaw(args, ends, field, world, ctx) {
  const { lookups } = ctx;
  const landing = onRunway(world, ctx.subjectId, ends, ['CLEARED_TO_LAND']);
  if (landing.length > 0) return refuse('LUAW_CONFLICT', { detail: `cleared to land: ${names(landing)} (3-9-4)` });
  const day = lookups.daylight(field, ctx.now) === 'DAY';
  const intersection = args.intersection ?? null;
  if (intersection !== null) {
    const rules = lookups.luawRules(args.runwayEnd);
    if (rules && rules.notVisible.includes(intersection)) return refuse('LUAW_NOT_VISIBLE', { detail: `${intersection} (3-9-4)` });
    if (!day && !(rules && rules.nightIntersections.includes(intersection))) {
      return refuse('LUAW_NIGHT_INTERSECTION', { detail: `${intersection} at night (3-9-4)` });
    }
  }
  const inPosition = onRunway(world, ctx.subjectId, ends, ['LUAW']);
  if (inPosition.length > 0 && !(day && assistStaffed(lookups, field))) {
    return refuse('SECOND_LUAW', { detail: `in position: ${names(inPosition)}; ${day ? 'local assist not staffed' : 'one at a time at night'} (3-9-4)` });
  }
  return null;
}

function checkLand(args, ends, world, ctx) {
  if (args.restrictedLowApproach === true) {
    const under = onRunway(world, ctx.subjectId, ends, ['LUAW', 'CLEARED_FOR_TAKEOFF']);
    if (under.length > 0) return refuse('LOW_APPROACH_OVER_LUAW', { detail: `${names(under)} (3-10-10)` });
  }
  const inPosition = onRunway(world, ctx.subjectId, ends, ['LUAW']);
  return inPosition.length > 0 ? refuse('LANDING_CONFLICT', { detail: `in position: ${names(inPosition)} (3-10-5)` }) : null;
}

const UNRELEASED = ['HOLD_FOR_RELEASE', 'VOID_PASSED'];

function checkTakeoff(ends, world, ctx) {
  const own = Object.hasOwn(world.flights, ctx.subjectId) ? world.flights[ctx.subjectId].facts.clearance : undefined;
  if (own && UNRELEASED.includes(own.state)) {
    return refuse('NOT_RELEASED', { detail: `clearance ${own.state} (P/CG HOLD FOR RELEASE, 4-3-4 f)` });
  }
  const over = onRunway(world, ctx.subjectId, ends, ['CLEARED_TO_LAND'], restricted);
  return over.length > 0 ? refuse('LOW_APPROACH_OVER_LUAW', { detail: `${names(over)} (3-10-10)` }) : null;
}

/**
 * @param {object} input a controller's Input
 * @param {object} world
 * @param {object} ctx Ctx (lookups, now)
 * @returns {object|null} a Refusal, or null (nothing against it here)
 */
function checkRunway(input, world, ctx) {
  if (!input || input.fact !== 'surface' || !KINDS.includes(input.kind)) return null;
  const args = input.args ?? {};
  const end = args.runwayEnd;
  const field = typeof end === 'string' ? ctx.lookups.fieldOf(end) : null;
  if (field === null || field === undefined) return null;
  const ends = ctx.lookups.runwayEnds(end);
  const here = { ...ctx, subjectId: input.subjectId };
  if (input.kind === 'luaw') return checkLuaw(args, ends, field, world, here);
  if (input.kind === 'land') return checkLand(args, ends, world, here);
  return checkTakeoff(ends, world, here);
}

module.exports = { checkRunway };
