'use strict';

// suaStatus, a place fact of a special use airspace (`placeKind: 'airspace'`; docs/wip/DES-STATE-MODEL.md §6.4b, H208,
// docs/wip/state-model-audit/sua.md). The place's values name `type`, `usingAgency`, `controllingAgency` (Positions),
// `jointUse` and `boundaryExempt`; this fact holds only the status and to whom the area is released.
//   COLD -> PEND -> HOT: ERAM's three states (7210.3 8-2-10); the using agency activates (14 CFR 73.15), and so does
//   the world, because the SOT booking is the one schedule (questions.md Q22).
//   release { to }: the using agency releases (= returns, 7400.2 21-1-8 a) the hot area to its controlling agency, who
//   may then authorise flight within it (14 CFR 73.15 (b), 7110.65 9-3-1 c); `to` must be that controlling agency, and
//   an area with none (a prohibited area, 7400.2 21-2-5 note) cannot be released.
//   recall: the using agency takes it back (7400.2 23-1-5 b). deactivate: back to COLD, released to nobody.
// HOT with `releasedTo` set means the area is returned to its controlling agency (9-3-1 c): the 9-3 procedures do not
// apply there, so a nonparticipant-separation alert (stage 4) must not fire on it. Only then may the controlling agency
// authorise participation (ruling M5; airspace participation, Task 10).
// A PROHIBITED area has no controlling agency and is always active (sua.md P1, ADR 0144): this machine starts every
// area COLD, so the stage-2 store makes a prohibited area HOT when it creates the place (the world may activate).

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');

const STATES = ['COLD', 'PEND', 'HOT'];

const to = (state, releasedTo = null) => ({ state, values: { releasedTo } });
const no = (fact, kind) => refuse('BAD_TRANSITION', { detail: `${kind} from ${fact.state}` });

function noArgs(kind, from, next) {
  return (fact, args) => checkArgs(args, {}) || (from.includes(fact.state) ? next(fact) : no(fact, kind));
}

function release(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['to'] });
  if (bad) return bad;
  if (fact.state !== 'HOT') return no(fact, 'release');
  const area = ctx.world.places[ctx.subjectId];
  if (!area) return refuse('UNKNOWN_SUBJECT', { detail: ctx.subjectId });
  const controlling = area.values.controllingAgency;
  if (typeof controlling !== 'string' || !controlling) return refuse('BAD_ARGS', { detail: `${area.id} has no controlling agency` });
  if (args.to !== controlling) return refuse('BAD_ARGS', { detail: `released only to the controlling agency ${controlling}` });
  return to('HOT', controlling);
}

function recall(fact, args) {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  if (fact.state !== 'HOT' || fact.values.releasedTo === null) return no(fact, 'recall');
  return to('HOT');
}

function check(next) {
  const r = next.values.releasedTo;
  if (Object.keys(next.values).join() !== 'releasedTo') return 'suaStatus values are exactly { releasedTo }';
  if (r !== null && (typeof r !== 'string' || !r)) return 'releasedTo is a Position or null';
  if (r !== null && next.state !== 'HOT') return `a ${next.state} area is released to nobody`;
  return null;
}

const SCHEDULE = [{ by: 'usingAgency' }, { by: 'world' }];

module.exports = defineFact({
  name: 'suaStatus',
  placeKinds: ['airspace'],
  states: STATES,
  initial: () => to('COLD'),
  transitions: {
    pend: noArgs('pend', ['COLD'], () => to('PEND')),
    activate: noArgs('activate', ['COLD', 'PEND'], () => to('HOT')),
    deactivate: noArgs('deactivate', ['PEND', 'HOT'], () => to('COLD')),
    release,
    recall,
  },
  writers: { pend: SCHEDULE, activate: SCHEDULE, deactivate: SCHEDULE, release: { by: 'usingAgency' }, recall: { by: 'usingAgency' } },
  cites: {
    pend: '7210.3 8-2-10; 14 CFR 73.15; H208',
    activate: '14 CFR 73.15; 73.17; 7210.3 8-2-10; H208',
    deactivate: '14 CFR 73.15; 73.17; 7210.3 8-2-10; H208',
    release: '14 CFR 73.15 (b); 73.17; 7110.65 9-3-1 c; H208',
    recall: '14 CFR 73.15; 7400.2 23-1-5 b; H208',
  },
  persist: { version: 1, check },
});
