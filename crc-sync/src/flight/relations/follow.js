'use strict';

// follow (7110.65 3-8-1 "follow (traffic)", 7-4-3 b 2; DES §5.5): a sequence instruction to the pilot, the strip's
// flight following its traffic. The runway's owner issues and ends it. It ends when the flight lands or is
// re-sequenced (local: 7110.65 names no end).
//   ISSUED  `issue { traffic }`
//   ENDED   `end`

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { flight, otherFlights, plainStep } = require('./parties.js');

function issue(args, ctx) {
  const bad = checkArgs(args, { required: ['traffic'] }) || otherFlights([args.traffic], ctx);
  if (bad) return bad;
  return { state: 'ISSUED', values: {}, parties: [flight('follower', ctx.subjectId), flight('traffic', args.traffic)] };
}

module.exports = defineRelation({
  kind: 'follow',
  states: ['ISSUED', 'ENDED'],
  creates: 'issue',
  initial: issue,
  transitions: { end: plainStep('end', ['ISSUED'], 'ENDED') },
  writers: { issue: { by: 'runwayOwner' }, end: { by: 'runwayOwner' } },
  cites: { issue: '3-8-1; 7-4-3 b 2', end: '3-8-1; local (landed or re-sequenced)' },
  persist: { version: 1, check: (next) => (Object.keys(next.values).length ? 'follow carries no values' : null) },
});
