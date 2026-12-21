'use strict';

// Effect rows on the clearance: the rules and plan an IFR clearance (or `IFR` typed, row 36) makes, and the release in
// the runway queue (docs/wip/DES-STATE-MODEL.md §5.2 rules, plan, clearance, §5.8, §6.2; STATE-MODEL-PLAN-S1 Task 13; H202; questions.md
// Q12). Rows 30 and 31 follow the runway end's release switch (STATE-MODEL-PLAN-S2 S12; questions.md Q2, Q3): the
// change is the place fact's, its subject the runway end.

const { stateOf, factOf, factChange, controllerHat, input, row } = require('./kit.js');
const { compareIds } = require('../requests.js');
const { releaseSwitchOf } = require('../world-reads.js');
const { routeRefusal } = require('../facts/lateral-route.js');
const { routeWords } = require('../grammar/route-words.js');

const QUEUE = ['HOLDING_SHORT', 'LUAW'];

/** The ACTIVE flights whose `pick(flight)` holds, in id order (R4: the order of derived inputs is the id order). */
function flightsWhere(world, pick) {
  return Object.values(world.flights).filter(fl => fl.life && fl.life.state === 'ACTIVE' && pick(fl))
    .sort((a, b) => compareIds(a.id, b.id));
}

/** The switch went from `from` to `to` in this change (a `set` to the state it had, or anything else, is not). */
const switched = (c, from, to) => factChange(c, 'releaseSwitch', ['set', 'revert']) && c.from.state === from && c.to.state === to;

/** The hold and the release owner's request for `flightId` at `end` (row 12's REQUIRED branch; Q12 e: no owner, no ask). */
function holdAndAsk(flightId, end, ctx) {
  const owner = ctx.lookups.releaseOwner(end);
  const hold = input(flightId, 'clearance', 'holdForRelease', { runwayEnd: end });
  if (typeof owner !== 'string' || !owner) return [hold];
  return [hold, { open: { subjectId: flightId, fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system', to: owner } }];
}

/** The runway end the flight waits at in the runway queue after change `c`, or null (back in it by a cancelled takeoff too). */
function queueEnd(c, world) {
  if (factChange(c, 'surface', ['holdShort', 'luaw', 'cancelTakeoff'])) return c.to.values.runwayEnd ?? null;
  if (!factChange(c, 'clearance', ['clear'])) return null;
  const surface = factOf(world, c.subjectId, 'surface');
  return surface && ['HOLDING_SHORT', 'LUAW'].includes(surface.state) ? surface.values.runwayEnd : null;
}

/** The clearance waits on `end`'s switch: CLEARED, or a standing release made for another end (R1 I1). */
function awaitsSwitch(clearance, end) {
  if (!clearance) return false;
  return clearance.state === 'CLEARED' || (clearance.state === 'RELEASED' && clearance.values.standing === true && clearance.values.runwayEnd !== end);
}

/** The standing release of `end` (AUTO): the switch, so it names the end (R1 I1; 4-3-4 a; H202). */
const standingAt = (flightId, end) => input(flightId, 'clearance', 'released', { standing: true, runwayEnd: end });

/** The plan a controller's change lets the flight adopt (lookups.adoptablePlan, plans/adopt.js), or null. */
function adoptable(c, ctx) {
  const hat = controllerHat(c);
  const planRef = hat === null ? null : ctx.lookups.adoptablePlan(c.subjectId, hat);
  return typeof planRef === 'string' && planRef ? planRef : null;
}

/** The route a `clear` change clears: the one it names, or the filed one; [] when there is none. */
function clearedRoute(c, ctx) {
  if (Array.isArray(c.args.route)) return c.args.route;
  const plan = ctx.lookups.filedPlan(c.subjectId);
  return typeof plan?.route === 'string' ? routeWords(plan.route.toUpperCase().split(/\s+/).filter(Boolean), plan) : [];
}

module.exports = [
  // 4-2-8: an IFR clearance makes a VFR (or SVFR) flight IFR.
  row('10', '4-2-8', (c, world) => (
    factChange(c, 'clearance', ['clear']) && ['VFR', 'SVFR'].includes(stateOf(world, c.subjectId, 'rules'))
      ? [input(c.subjectId, 'rules', 'ifr')] : [])),

  // DES §5.2 plan: the plan is ACTIVE on the first IFR clearance (every `clear` is an IFR clearance). A flight with no
  // plan adopts the callsign's one free filed plan its Facility receives (H193, B12; ADR 0191 §7: VFR to IFR).
  row('11', 'DES §5.2 plan; H193', (c, world, ctx) => {
    if (!factChange(c, 'clearance', ['clear'])) return [];
    const plan = stateOf(world, c.subjectId, 'plan');
    if (plan === 'FILED') return [input(c.subjectId, 'plan', 'activate')];
    if (plan !== 'NONE') return [];
    const planRef = adoptable(c, ctx);
    return [input(c.subjectId, 'plan', 'activate', planRef === null ? {} : { planRef })];
  }),

  // H193, B12; ADR 0191 §7: `IFR` typed by a controller on a flight with no plan files the callsign's one free filed plan
  // its Facility receives; the clearance then activates it (row 11). The clearance's own IFR (row 10) is row 11's.
  row('36', 'H193; ADR 0191 §7', (c, world, ctx) => {
    if (!factChange(c, 'rules', ['ifr']) || stateOf(world, c.subjectId, 'plan') !== 'NONE') return [];
    const planRef = adoptable(c, ctx);
    return planRef === null ? [] : [input(c.subjectId, 'plan', 'file', { planRef })];
  }),

  // 4-3-4 a, b; H202; local (DES §5.8: the request opens when the tower holds the flight in the runway queue). At a
  // towered field the runway end's switch decides: AUTO is a standing release (CLEARED implies RELEASED); REQUIRED
  // holds the release and asks the end's release owner, from the system. No owner: hold, nobody to ask (Q12 e). No
  // switch known: nothing (ADR 0172 §6). The queue is reached by holding short or lining up, or the clearance comes
  // while the flight is already there (3-9-4: "delivers or amends an ATC clearance to an aircraft ... holding short
  // ... or holding in position"; final review 2 #4). A standing release is the switch of the end it was made for: in the
  // queue at another end the flight waits on that end's switch again (mid review R1 I1: held and asked at a REQUIRED
  // end, standing again at an AUTO one; 4-3-4 b, H202).
  row('12', '4-3-4 a, b; H202; local (DES §5.8); 3-9-4; R1 I1', (c, world, ctx) => {
    const end = queueEnd(c, world);
    if (end === null || !awaitsSwitch(factOf(world, c.subjectId, 'clearance'), end)) return [];
    const field = end ? ctx.lookups.fieldOf(end) : null;
    if (field === null || ctx.lookups.towered(field) !== true) return [];
    const sw = releaseSwitchOf(world, end);
    if (sw === 'AUTO') return [standingAt(c.subjectId, end)];
    return sw === 'REQUIRED' ? holdAndAsk(c.subjectId, end, ctx) : [];
  }),

  // H195; TBL 2-3-11, cleared as filed: the cleared route stands on the lateral fact (the ROUTE block), so a later DCT to a fix on it
  // trims it (4-4-6). Only while the flight is on its route or a direct: a vector, hold, area or approach is the
  // controller's newer instruction. A filed route with a name nobody knows is left off: the clearance as filed stands.
  row('33', 'H195; TBL 2-3-11 CAF; 4-4-6', (c, world, ctx) => {
    if (!factChange(c, 'clearance', ['clear']) || !['ROUTE', 'DIRECT'].includes(stateOf(world, c.subjectId, 'lateral'))) return [];
    const route = clearedRoute(c, ctx);
    return route.length === 0 || routeRefusal(route, ctx.lookups) ? [] : [input(c.subjectId, 'lateral', 'route', { route: [...route] })];
  }),

  // S12 (handoff finding 2); questions.md Q2: the switch going REQUIRED reaches the flights already in that end's runway
  // queue, not yet cleared for takeoff. A CLEARED one, or one RELEASED by the standing release, is held and the release
  // owner asked (release-switch.js: "every departure off this end waits for the release owner's release"; 4-3-4 b; H202).
  // An owner's own release stands. The request is the system's on another subject than the place typed on, so it is
  // asked, never self-granted (Q1).
  row('30', '4-3-4 b; H202; S12; questions.md Q2', (c, world, ctx) => {
    if (!switched(c, 'AUTO', 'REQUIRED')) return [];
    const end = c.subjectId;
    const field = ctx.lookups.fieldOf(end);
    if (field === null || field === undefined || ctx.lookups.towered(field) !== true) return [];
    return flightsWhere(world, fl => {
      const s = fl.facts.surface;
      const k = fl.facts.clearance;
      return QUEUE.includes(s.state) && s.values.runwayEnd === end
        && (k.state === 'CLEARED' || (k.state === 'RELEASED' && k.values.standing === true));
    }).flatMap(fl => holdAndAsk(fl.id, end, ctx));
  }),

  // H189; 4-3-4 a; questions.md Q3: the switch back at AUTO (by its owner, or the world's revert when the field's last
  // release Position leaves) releases every flight held at that end by the switch, standing. A hold the clearance stated
  // (HFR at a field without an operating tower) names no runway end and stays. The open release requests void by
  // version (requests.js voidIfMoved).
  row('31', 'H189; 4-3-4 a; questions.md Q3', (c, world) => {
    if (!switched(c, 'REQUIRED', 'AUTO')) return [];
    return flightsWhere(world, fl => fl.facts.clearance.state === 'HOLD_FOR_RELEASE' && fl.facts.clearance.values.runwayEnd === c.subjectId)
      .map(fl => standingAt(fl.id, c.subjectId));
  }),
];
