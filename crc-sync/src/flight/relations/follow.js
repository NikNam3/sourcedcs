'use strict';

// follow (7110.65 3-8-1 "follow (traffic)", 7-4-3 b 2; DES §5.5): a sequence instruction to the pilot, the strip's
// flight following its traffic. The runway's owner (the tower, 3-8-1) or the control holder (approach, 7-4-3 b 2)
// issues and ends it. An airborne arrival has no surface runway end, so the entry names the field (`field`, questions.md
// Q13: the grammar adds the hat's one field) for the runwayOwner rule to read. It ends when the flight lands or is
// re-sequenced (local: 7110.65 names no end).
//   ISSUED  `issue { traffic, field? }`
//   ENDED   `end { field? }`; also when the follower's or the traffic's record ends (questions.md Q10)

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { flight, otherFlights } = require('./parties.js');

/** BAD_ARGS unless `field`, when given, is a non-empty string (the writer rule reads it; the lookups judge it). */
const badField = (field) => (field === undefined || (typeof field === 'string' && field)
  ? null : refuse('BAD_ARGS', { detail: 'field must be a field id' }));

function issue(args, ctx) {
  const bad = checkArgs(args, { required: ['traffic'], optional: ['field'] }) || badField(args.field)
    || otherFlights([args.traffic], ctx);
  if (bad) return bad;
  return { state: 'ISSUED', values: {}, parties: [flight('follower', ctx.subjectId), flight('traffic', args.traffic)] };
}

function end(relation, args) {
  const bad = checkArgs(args, { optional: ['field'] }) || badField(args.field);
  if (bad) return bad;
  if (relation.state !== 'ISSUED') return refuse('BAD_TRANSITION', { detail: `end from ${relation.state}` });
  return { state: 'ENDED', values: relation.values };
}

const WRITERS = [{ by: 'runwayOwner' }, { by: 'controlHolder' }];

module.exports = defineRelation({
  kind: 'follow',
  states: ['ISSUED', 'ENDED'],
  creates: 'issue',
  initial: issue,
  transitions: { end },
  writers: { issue: WRITERS, end: WRITERS },
  cites: { issue: '3-8-1; 7-4-3 b 2', end: '3-8-1; local (landed or re-sequenced)' },
  pilot: { issue: (args, { role }) => (role === 'follower' ? 'CANNOT' : 'NOTHING'), end: 'NOTHING' },
  persist: { version: 1, check: (next) => (Object.keys(next.values).length ? 'follow carries no values' : null) },
  onFlightEnded: (relation) => (relation.state === 'ISSUED' ? { kind: 'end', args: {} } : null),
});
