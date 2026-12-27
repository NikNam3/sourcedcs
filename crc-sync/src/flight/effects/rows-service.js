'use strict';

// Effect rows on service: IFR cancelled, radar and VFR service terminated, the plan awaiting its cancel, lost contact
// (docs/wip/DES-STATE-MODEL.md §5.2 plan, radarId, vfrService, §5.3; STATE-MODEL-PLAN-S1 Task 13; questions.md Q13,
// Q28; carry.md M11: a 7600 squawk enters as frequency `lost { cause: '7600' }`, so the brief's row 9 is gone).
// Radar service is terminated only where it was given (IDENTIFIED or CONTACT_LOST): NONE -> TERMINATED would be legal
// but would tell of a service the flight never had (Q28's guard, read strictly).

const { factOf, stateOf, factChange, input, row } = require('./kit.js');
const { ADVISORY } = require('../grammar/handoff-words.js');

const RADAR_SERVICE = ['IDENTIFIED', 'CONTACT_LOST'];
const toAdvisory = (c) => factChange(c, 'frequency', ['send']) && c.args.outside === ADVISORY;

/** radarId and vfrService terminate, each where there is a service to end. */
function terminate(world, id, { vfr = true } = {}) {
  const out = [];
  if (RADAR_SERVICE.includes(stateOf(world, id, 'radarId'))) out.push(input(id, 'radarId', 'terminate'));
  if (vfr && ![null, 'NONE'].includes(stateOf(world, id, 'vfrService'))) out.push(input(id, 'vfrService', 'terminate'));
  return out;
}

/** The field an IFR arrival lands at (Q13): its approach's runway end's field, else its clearance's destination. */
function arrivalField(world, id, lookups) {
  const end = factOf(world, id, 'lateral')?.values?.approach?.runwayEnd ?? null;
  const field = end !== null ? lookups.fieldOf(end) : null;
  return field ?? factOf(world, id, 'clearance')?.values?.destination ?? null;
}

module.exports = [
  // 3-10-12 d (IFR ends at the overhead's initial point) and AIM 5-1-15 (the pilot cancels): the plan is cancelled. A
  // FILED plan the pilot cancels before the clearance too (ADR 0191 §7), so the website keeps no live plan.
  row('3', '3-10-12 d, AIM 5-1-15; ADR 0191 §7', (c, world) => {
    if (!factChange(c, 'rules', ['vfr']) || !['cancel', 'initial'].includes(c.args.reason)) return [];
    const plan = stateOf(world, c.subjectId, 'plan');
    const open = ['ACTIVE', 'AWAITING_CANCEL'].includes(plan) || (plan === 'FILED' && c.args.reason === 'cancel');
    return open ? [input(c.subjectId, 'plan', 'cancel')] : [];
  }),

  // 5-1-9 b 2: radar service is terminated automatically when the aircraft "has landed or has been instructed to change
  // to advisory frequency"; VFR service with it (DES §5.2 vfrService).
  row('4', '5-1-9 b', (c, world) => {
    const landed = factChange(c, 'surface', ['landed']) && c.to.values.landingType === 'FULL_STOP';
    return landed || toAdvisory(c) ? terminate(world, c.subjectId) : [];
  }),

  // 4-8-8 (communications release: "change to advisory frequency approved"), 4-2-10: an IFR arrival to a field without
  // an operating tower keeps its plan open until the cancel. No field known, or its tower unknown: nothing (Q13; ADR
  // 0172 §6, unknown is not untowered).
  row('7', '4-8-8, 4-2-10', (c, world, ctx) => {
    if (!toAdvisory(c) || stateOf(world, c.subjectId, 'rules') !== 'IFR' || stateOf(world, c.subjectId, 'plan') !== 'ACTIVE') return [];
    const field = arrivalField(world, c.subjectId, ctx.lookups);
    return field !== null && ctx.lookups.towered(field) === false
      ? [input(c.subjectId, 'plan', 'awaitCancel', { arrivalAt: ctx.now })] : [];
  }),

  // 10-3-1 b: radar contact and communications lost together is an emergency at once (7600 is frequency lost, M11).
  row('8', '10-3-1 b', (c, world) => {
    if (!factChange(c, 'radarId', ['lost']) && !factChange(c, 'frequency', ['lost'])) return [];
    const both = stateOf(world, c.subjectId, 'radarId') === 'CONTACT_LOST' && stateOf(world, c.subjectId, 'frequency') === 'LOST';
    return both && stateOf(world, c.subjectId, 'emergency') !== 'DISTRESS' ? [input(c.subjectId, 'emergency', 'lostContact')] : [];
  }),

  // 5-1-9 b 1 (Q28): "An aircraft cancels its IFR flight plan, except within Class B airspace, Class C airspace": where its
  // track is tells which.
  row('25', '5-1-9 b 1', (c, world, ctx) => {
    if (!factChange(c, 'rules', ['vfr']) || c.args.reason !== 'cancel') return [];
    if (['B', 'C'].includes(ctx.lookups.classAt(c.subjectId))) return [];
    return terminate(world, c.subjectId, { vfr: false });
  }),

  // AIM 5-1-15: with its IFR clearance goes the altitude it was assigned; at the overhead's initial point it stays, the pattern's.
  row('58', 'AIM 5-1-15; 7-7-5', (c, world) => {
    if (!factChange(c, 'rules', ['vfr']) || c.args.reason !== 'cancel') return [];
    const v = factOf(world, c.subjectId, 'vertical')?.values;
    const isAssigned = v && [v.alt, v.lo, v.expectAlt].some(x => x !== null) || v?.crossings.length > 0;
    return isAssigned ? [input(c.subjectId, 'vertical', 'resumeVfr')] : [];
  }),
];
