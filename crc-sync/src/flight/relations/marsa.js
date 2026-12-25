'use strict';

// marsa (7110.65 2-1-11, 9-2-13; DES §5.5; H203, H206): the military declares MARSA and ATC records it; "ATC
// facilities do not invoke or deny MARSA" (2-1-11), so there is no request and no refusal of it. It ends when ATC says
// "MARSA terminated" (9-2-13, the control holder) or the participants end it. No interlock voids it on an instruction
// (H206: today's rule had no FAA basis). Parties: the strip's flight and the others, all `participant`, in order.
//   RECORDED    `record { flights }`; `leave { flightId }`, the world: a participant's record ended while two or more
//               others remain, and the MARSA stands among them without it (new version; mid review R1 M6). MARSA is the
//               participants' declaration and ATC does not end it for the others (2-1-11).
//   TERMINATED  `terminate`; also when a participant's record ends and fewer than two flights would remain (Q10)

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { flight, otherFlights, plainStep } = require('./parties.js');

function record(args, ctx) {
  const bad = checkArgs(args, { required: ['flights'] }) || otherFlights(args.flights, ctx);
  if (bad) return bad;
  const ids = [ctx.subjectId, ...args.flights];
  return { state: 'RECORDED', values: {}, parties: ids.map((id, i) => flight('participant', id, i + 1)) };
}

/** The flight parties of `relation`, in order. */
const participants = (relation) => relation.parties.filter(p => p.flightId !== undefined);

function leave(relation, args) {
  const bad = checkArgs(args, { required: ['flightId'] });
  if (bad) return bad;
  if (relation.state !== 'RECORDED') return refuse('BAD_TRANSITION', { detail: `leave from ${relation.state}` });
  const now = participants(relation);
  if (!now.some(p => p.flightId === args.flightId)) return refuse('BAD_ARGS', { detail: `${args.flightId} is not a participant` });
  const stay = now.filter(p => p.flightId !== args.flightId);
  if (stay.length < 2) return refuse('BAD_TRANSITION', { detail: 'MARSA needs two flights or more: terminate it' });
  return { state: 'RECORDED', values: relation.values, parties: stay.map((p, i) => flight('participant', p.flightId, i + 1)) };
}

/** The end step for `flightId`'s ended record (see the head), or null once TERMINATED. */
function onFlightEnded(relation, flightId) {
  if (relation.state !== 'RECORDED') return null;
  return participants(relation).length > 2 ? { kind: 'leave', args: { flightId } } : { kind: 'terminate', args: {} };
}

module.exports = defineRelation({
  kind: 'marsa',
  states: ['RECORDED', 'TERMINATED'],
  creates: 'record',
  initial: record,
  transitions: { terminate: plainStep('terminate', ['RECORDED'], 'TERMINATED'), leave },
  writers: { record: { by: 'party' }, terminate: [{ by: 'controlHolder' }, { by: 'party' }], leave: { by: 'world' } },
  cites: { record: '2-1-11; 9-2-13; H206', terminate: '9-2-13; 2-1-11; H206', leave: '2-1-11; questions.md Q10; mid review R1 M6' },
  onFlightEnded,
  pilot: { terminate: 'NOTHING', leave: 'NOTHING', record: 'CANNOT' },
  persist: {
    version: 1,
    check: (next) => {
      if (Object.keys(next.values).length) return 'marsa carries no values';
      const flights = next.parties.filter(p => p.flightId);
      return flights.length >= 2 ? null : 'MARSA needs two flights or more';
    },
  },
});
