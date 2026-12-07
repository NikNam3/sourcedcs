'use strict';

// Effect rows on the clearance: the rules and plan an IFR clearance makes, and the release in the runway queue
// (docs/wip/DES-STATE-MODEL.md §5.2 rules, plan, clearance, §5.8, §6.2; STATE-MODEL-PLAN-S1 Task 13; H202; questions.md
// Q12).

const { stateOf, factOf, factChange, input, row } = require('./kit.js');

/** The runway end the flight waits at in the runway queue after change `c`, or null. */
function queueEnd(c, world) {
  if (factChange(c, 'surface', ['holdShort', 'luaw'])) return c.to.values.runwayEnd ?? null;
  if (!factChange(c, 'clearance', ['clear'])) return null;
  const surface = factOf(world, c.subjectId, 'surface');
  return surface && ['HOLDING_SHORT', 'LUAW'].includes(surface.state) ? surface.values.runwayEnd : null;
}

module.exports = [
  // 4-2-8: an IFR clearance makes a VFR (or SVFR) flight IFR.
  row('10', '4-2-8', (c, world) => (
    factChange(c, 'clearance', ['clear']) && ['VFR', 'SVFR'].includes(stateOf(world, c.subjectId, 'rules'))
      ? [input(c.subjectId, 'rules', 'ifr')] : [])),

  // DES §5.2 plan: the plan is ACTIVE on the first IFR clearance (every `clear` is an IFR clearance).
  row('11', 'DES §5.2 plan', (c, world) => (
    factChange(c, 'clearance', ['clear']) && ['NONE', 'FILED'].includes(stateOf(world, c.subjectId, 'plan'))
      ? [input(c.subjectId, 'plan', 'activate')] : [])),

  // 4-3-4 a, b; H202; local (DES §5.8: the request opens when the tower holds the flight in the runway queue). At a
  // towered field the runway end's switch decides: AUTO is a standing release (CLEARED implies RELEASED); REQUIRED
  // holds the release and asks the end's release owner, from the system. No owner: hold, nobody to ask (Q12 e). No
  // switch known: nothing (ADR 0172 §6). The queue is reached by holding short or lining up, or the clearance comes
  // while the flight is already there (3-9-4: "delivers or amends an ATC clearance to an aircraft ... holding short
  // ... or holding in position"; final review 2 #4).
  row('12', '4-3-4 a, b; H202; local (DES §5.8); 3-9-4', (c, world, ctx) => {
    const end = queueEnd(c, world);
    if (end === null || stateOf(world, c.subjectId, 'clearance') !== 'CLEARED') return [];
    const field = end ? ctx.lookups.fieldOf(end) : null;
    if (field === null || ctx.lookups.towered(field) !== true) return [];
    const sw = ctx.lookups.releaseSwitch(end);
    if (sw === 'AUTO') return [input(c.subjectId, 'clearance', 'released')];
    if (sw !== 'REQUIRED') return [];
    const owner = ctx.lookups.releaseOwner(end);
    const hold = input(c.subjectId, 'clearance', 'holdForRelease', { runwayEnd: end });
    if (typeof owner !== 'string' || !owner) return [hold];
    return [hold, { open: { subjectId: c.subjectId, fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system', to: owner } }];
  }),
];
