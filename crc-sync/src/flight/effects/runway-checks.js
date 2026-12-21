'use strict';

// checkRunway: the LUAW and landing-clearance rules of a facility without a safety logic system (ours), checked over
// the other flights before a controller's runway entry is applied (docs/wip/DES-STATE-MODEL.md §5.2 surface;
// STATE-MODEL-PLAN-S1 Task 13; 7110.65 3-9-4, 3-10-5, 3-10-10, read 2026-12-06 in docs/wip/state-model-audit/faa.md).
// "The same runway" is the pavement: every end lookups.runwayEnds(E) names (questions.md Q27). Only ACTIVE flights
// other than the subject count.
//   luaw, takeoff, land E (land: not a low approach, which 3-3-2 does not name)
//               RUNWAY_NOT_OPEN      the runway is closed or suspended (world-reads.js runwayStatusOf): "inform him/her
//                                    that a clearance cannot be issued" (3-3-2). Asked before every other check
//   luaw E      LUAW_LC_COMBINED     the controller working the field's runways (runwayOwner) also works a Position whose
//                                    role is neither LC nor LOCAL_ASSIST (lookups.holderHats): "LUAW operations ... must
//                                    not be conducted ... when the local control position is combined with any other
//                                    position except local assist/local monitor" (7210.3 10-3-8; S4 Task 14)
//               LUAW_CONFLICT        another flight cleared to land (any landing type) on the runway (3-9-4)
//               LUAW_NOT_VISIBLE     its intersection is one luawRules(E).notVisible names (3-9-4), any time; or, with
//                                    no intersection, the full-length departure point is not visible from the tower
//                                    (luawRules(E).departurePointVisible not true): "Do not authorize an aircraft to
//                                    line up and wait when the departure point is not visible from the tower, unless the
//                                    aircraft's position can be verified by ASDE or the runway is used for departures
//                                    only" (3-9-4). Those exceptions are the facility's: its file sets the flag true
//                                    where one applies (STATE-MODEL-PLAN-S2 S1). An end with rules that do not say is
//                                    refused (the side that never guesses)
//               LUAW_NIGHT_INTERSECTION  an intersection at night not in luawRules(E).nightIntersections (3-9-4)
//               SECOND_LUAW          another flight in LUAW on the runway: by day only with a Position of role
//                                    LOCAL_ASSIST of this field staffed (3-9-4; 7210.3 local assist); at night never
//                                    (H210: 3-9-4 bars it only "between sunrise and sunset" and allows one at a time
//                                    for a night intersection LUAW; the full-length night ban is our reading)
//   land E      LOW_APPROACH_OVER_LUAW  an altitude-restricted low approach over a flight in LUAW or cleared for
//                                    takeoff (3-10-10)
//               LANDING_CONFLICT     another flight in LUAW on the runway, or cleared for takeoff from LUAW and not yet
//                                    known to roll (3-10-5, 3-9-4: "until the aircraft in position has exited the
//                                    runway or starts takeoff roll"; a takeoff clearance is not the roll, and with no
//                                    track the roll is unknown; 3-10-6: no anticipating separation with LUAW; final
//                                    review 2 #5). A flight cleared to LUAW is in LUAW at once, so "taxiing to LUAW" is
//                                    covered
//   takeoff E   NOT_RELEASED         the flight's own clearance is HOLD_FOR_RELEASE or VOID_PASSED: the IFR departure
//                                    clearance "is not valid until a release time or additional instructions have
//                                    been received" (P/CG HOLD FOR RELEASE), and void if not off by the void time
//                                    (4-3-4 f); ruling M18. RELEASED with its release time still ahead (4-3-4 c: "the
//                                    earliest time an aircraft may depart") or its void time reached before the world's
//                                    voidPassed arrived (4-3-4 f). CLEARED at a towered field whose end's switch is
//                                    REQUIRED: the release was never given (H202, 4-3-4 b; H231). RELEASED by the
//                                    standing release of another end, at a REQUIRED end: that end's switch never
//                                    released it (mid review R1 I1; row 12 takes it back first, this is the backstop).
//                                    NONE (VFR), CLEARED elsewhere and RELEASED in its window pass
//               LOW_APPROACH_OVER_LUAW  under a flight cleared for an altitude-restricted low approach (3-10-10 "or a
//                                    departing aircraft")
// Daylight is lookups.daylight(field, ctx.now); anything but DAY (night, or unknown) is night: the refusal is the side
// that never guesses (ADR 0172 §6). An end the lookups do not know passes here; the transition refuses it.

const { refuse } = require('../refusal.js');
const { ROLES } = require('../../efsp/authority/roles.js');
const { releaseSwitchOf, runwayStatusOf } = require('../world-reads.js');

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

/** The Positions besides LC and local assist that the field's runway owner's controller also works (7210.3 10-3-8). */
function combinedWith(lookups, field) {
  const owner = lookups.runwayOwner(field);
  if (!owner) return [];
  return lookups.holderHats(owner).filter(h => ![ROLES.LC, ROLES.LOCAL_ASSIST].includes(lookups.roleOf(h)));
}

function checkLuaw(args, ends, field, world, ctx) {
  const { lookups } = ctx;
  const combined = combinedWith(lookups, field);
  if (combined.length) return refuse('LUAW_LC_COMBINED', { detail: `local control is combined with ${combined.join(', ')} (7210.3 10-3-8)` });
  const landing = onRunway(world, ctx.subjectId, ends, ['CLEARED_TO_LAND']);
  if (landing.length > 0) return refuse('LUAW_CONFLICT', { detail: `cleared to land: ${names(landing)} (3-9-4)` });
  const day = lookups.daylight(field, ctx.now) === 'DAY';
  const intersection = args.intersection ?? null;
  const rules = lookups.luawRules(args.runwayEnd);
  if (intersection === null && rules && rules.departurePointVisible !== true) {
    return refuse('LUAW_NOT_VISIBLE', { detail: `${args.runwayEnd}: the departure point is not visible from the tower (3-9-4)` });
  }
  if (intersection !== null) {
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
  const inPosition = [...onRunway(world, ctx.subjectId, ends, ['LUAW']),
    ...onRunway(world, ctx.subjectId, ends, ['CLEARED_FOR_TAKEOFF'], v => v.before === 'LUAW')];
  return inPosition.length > 0 ? refuse('LANDING_CONFLICT', { detail: `in position: ${names(inPosition)} (3-10-5)` }) : null;
}

const UNRELEASED = ['HOLD_FOR_RELEASE', 'VOID_PASSED'];

/** Why the flight's own clearance does not let it depart from `end` now, or null. */
function releaseProblem(own, end, field, world, ctx) {
  if (!own) return null;
  if (UNRELEASED.includes(own.state)) return `clearance ${own.state} (P/CG HOLD FOR RELEASE, 4-3-4 f)`;
  const v = own.values;
  if (own.state === 'RELEASED' && v.releaseAt !== null && ctx.now < v.releaseAt) return 'before the release time (4-3-4 c)';
  if (own.state === 'RELEASED' && v.voidAt !== null && ctx.now >= v.voidAt) return 'the void time has passed (4-3-4 f)';
  const required = ctx.lookups.towered(field) === true && releaseSwitchOf(world, end) === 'REQUIRED';
  if (own.state === 'CLEARED' && required) return `cleared, never released: ${end} needs a release (H202, 4-3-4 b)`;
  if (own.state === 'RELEASED' && v.standing === true && v.runwayEnd !== end && required) {
    return `the standing release is ${v.runwayEnd}'s: ${end} needs a release (H202, 4-3-4 b)`;
  }
  return null;
}

function checkTakeoff(end, field, ends, world, ctx) {
  const own = Object.hasOwn(world.flights, ctx.subjectId) ? world.flights[ctx.subjectId].facts.clearance : undefined;
  const unreleased = releaseProblem(own, end, field, world, ctx);
  if (unreleased) return refuse('NOT_RELEASED', { detail: unreleased });
  const over = onRunway(world, ctx.subjectId, ends, ['CLEARED_TO_LAND'], restricted);
  return over.length > 0 ? refuse('LOW_APPROACH_OVER_LUAW', { detail: `${names(over)} (3-10-10)` }) : null;
}

/** The runway of `end` takes no clearance now (3-3-2), or null. */
function checkOpen(input, end, world) {
  if (input.kind === 'land' && input.args.landingType === 'LOW_APPROACH') return null;
  const status = runwayStatusOf(world, end);
  return status === null || status === 'OPEN' ? null : refuse('RUNWAY_NOT_OPEN', { detail: `${end}: ${status} (3-3-2)` });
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
  const notOpen = checkOpen(input, end, world);
  if (notOpen) return notOpen;
  const ends = ctx.lookups.runwayEnds(end);
  const here = { ...ctx, subjectId: input.subjectId };
  if (input.kind === 'luaw') return checkLuaw(args, ends, field, world, here);
  if (input.kind === 'land') return checkLand(args, ends, world, here);
  return checkTakeoff(end, field, ends, world, here);
}

module.exports = { checkRunway };
