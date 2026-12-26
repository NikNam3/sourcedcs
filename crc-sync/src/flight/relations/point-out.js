'use strict';

// pointOut (P/CG RADAR POINT OUT; 7110.65 5-4-7; DES §5.5; H203): the transferring controller obtains the receiving
// controller's approval before the flight enters the receiver's airspace (5-4-7 a 1); radar identification moves,
// communications do not. Three parties: the flight, the transferring Position (the hat that proposed) and the receiver.
//   PROPOSED   `propose { to }` by the control holder; asks the receiver (requestFor), DES §5.4
//   APPROVED   `approve { restrictions? }`, the receiver only (5-4-7 b; restrictions 5-4-7 b 3, kept until it ends)
//   ENDED      `end { reason }`, the world: leftArea after approval, handedOff when control moves, proposed or approved
//              (local: 7110.65 gives no end, DES §11b), notApproved when the request closed without a grant (refused,
//              withdrawn or void), flightEnded when the flight's record ended (questions.md Q10)

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { flight, position, partyWith } = require('./parties.js');

const ENDS = Object.freeze({ leftArea: ['APPROVED'], handedOff: ['PROPOSED', 'APPROVED'], notApproved: ['PROPOSED'],
  flightEnded: ['PROPOSED', 'APPROVED'] });

function propose(args, ctx) {
  const bad = checkArgs(args, { required: ['to'] });
  if (bad) return bad;
  if (!ctx.hat) return refuse('NOT_WRITER', { detail: 'a point-out is proposed by a Position' });
  if (!ctx.lookups.isPosition(args.to)) return refuse('UNKNOWN_POSITION', { detail: String(args.to) });
  if (args.to === ctx.hat) return refuse('BAD_ARGS', { detail: 'a point-out goes to another Position' });
  return { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [flight('flight', ctx.subjectId), position('transferring', ctx.hat), position('receiver', args.to)] };
}

function approve(relation, args, ctx) {
  const bad = checkArgs(args, { optional: ['restrictions'] });
  if (bad) return bad;
  if (relation.state !== 'PROPOSED') return refuse('BAD_TRANSITION', { detail: `approve from ${relation.state}` });
  const receiver = partyWith(relation, 'receiver').positionId;
  if (ctx.hat && ctx.hat !== receiver) return refuse('NOT_WRITER', { by: receiver });
  const r = args.restrictions;
  if (r !== undefined && (typeof r !== 'string' || !r.trim())) return refuse('BAD_ARGS', { detail: 'restrictions must be stated' });
  return { state: 'APPROVED', values: { ...relation.values, restrictions: r ?? null } };
}

function end(relation, args) {
  const bad = checkArgs(args, { required: ['reason'] });
  if (bad) return bad;
  if (!Object.hasOwn(ENDS, args.reason)) return refuse('BAD_ARGS', { detail: `unknown reason ${args.reason}` });
  if (!ENDS[args.reason].includes(relation.state)) return refuse('BAD_TRANSITION', { detail: `${args.reason} from ${relation.state}` });
  return { state: 'ENDED', values: { ...relation.values, reason: args.reason } };
}

function check(next) {
  const { restrictions, reason } = next.values;
  if (Object.keys(next.values).sort().join() !== 'reason,restrictions') return 'pointOut values are { restrictions, reason }';
  if (restrictions !== null && typeof restrictions !== 'string') return 'restrictions is text or null';
  if ((reason === null) !== (next.state !== 'ENDED')) return 'only an ENDED point-out has a reason';
  if (!['transferring', 'receiver'].every(role => next.parties.some(p => p.role === role && p.positionId))) {
    return 'a point-out names its transferring and receiving Positions';
  }
  return null;
}

module.exports = defineRelation({
  kind: 'pointOut',
  states: ['PROPOSED', 'APPROVED', 'ENDED'],
  creates: 'propose',
  initial: propose,
  transitions: { approve, end },
  writers: { propose: { by: 'controlHolder' }, approve: { by: 'party', partyRole: 'receiver' }, end: { by: 'world' } },
  cites: {
    propose: 'P/CG RADAR POINT OUT; 5-4-7 a 1',
    approve: 'P/CG RADAR POINT OUT; 5-4-7 b; 5-4-7 b 3',
    end: 'local (DES §11b: 7110.65 gives no end condition)',
  },
  pilot: { propose: 'NOTHING', approve: 'NOTHING', end: 'NOTHING' },
  persist: { version: 1, check },
  onFlightEnded: (relation) => (ENDS.flightEnded.includes(relation.state) ? { kind: 'end', args: { reason: 'flightEnded' } } : null),
  requestFor: (relation) => (relation.state === 'PROPOSED'
    ? { to: partyWith(relation, 'receiver').positionId, transition: { kind: 'approve', args: {} } }
    : null),
});
