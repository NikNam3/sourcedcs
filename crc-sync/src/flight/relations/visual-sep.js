'use strict';

// visualSep (7110.65 7-2-1; DES §5.5): visual separation between the strip's flight and its traffic, applied by the
// tower (7-2-1 a, the tower sees both) or by the pilot ("traffic in sight, maintain visual separation", 7-2-1 b). Who
// applied it is stated, never guessed. Wake intervals stay the tower controller's (H209): no check here.
//   APPLIED  `apply { traffic, by: tower|pilot }`
//   ENDED    `end`

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { flight, otherFlights, plainStep } = require('./parties.js');

const BY = Object.freeze(['tower', 'pilot']);

function apply(args, ctx) {
  const bad = checkArgs(args, { required: ['traffic', 'by'] });
  if (bad) return bad;
  if (!BY.includes(args.by)) return refuse('BAD_ARGS', { detail: `visual separation is applied by tower or pilot, not ${args.by}` });
  const other = otherFlights([args.traffic], ctx);
  if (other) return other;
  return { state: 'APPLIED', values: { by: args.by }, parties: [flight('flight', ctx.subjectId), flight('traffic', args.traffic)] };
}

module.exports = defineRelation({
  kind: 'visualSep',
  states: ['APPLIED', 'ENDED'],
  creates: 'apply',
  initial: apply,
  transitions: { end: plainStep('end', ['APPLIED'], 'ENDED') },
  writers: { apply: { by: 'party' }, end: { by: 'party' } },
  cites: { apply: '7-2-1', end: '7-2-1' },
  persist: {
    version: 1,
    check: (next) => (Object.keys(next.values).join() === 'by' && BY.includes(next.values.by) ? null : 'visualSep values are { by }'),
  },
});
