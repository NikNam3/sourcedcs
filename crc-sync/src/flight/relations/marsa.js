'use strict';

// marsa (7110.65 2-1-11, 9-2-13; DES §5.5; H203, H206): the military declares MARSA and ATC records it; "ATC
// facilities do not invoke or deny MARSA" (2-1-11), so there is no request and no refusal of it. It ends when ATC says
// "MARSA terminated" (9-2-13, the control holder) or the participants end it. No interlock voids it on an instruction
// (H206: today's rule had no FAA basis). Parties: the strip's flight and the others, all `participant`, in order.
//   RECORDED    `record { flights }`
//   TERMINATED  `terminate`; also when a participant's record ends (questions.md Q10)

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { flight, otherFlights, plainStep } = require('./parties.js');

function record(args, ctx) {
  const bad = checkArgs(args, { required: ['flights'] }) || otherFlights(args.flights, ctx);
  if (bad) return bad;
  const ids = [ctx.subjectId, ...args.flights];
  return { state: 'RECORDED', values: {}, parties: ids.map((id, i) => flight('participant', id, i + 1)) };
}

module.exports = defineRelation({
  kind: 'marsa',
  states: ['RECORDED', 'TERMINATED'],
  creates: 'record',
  initial: record,
  transitions: { terminate: plainStep('terminate', ['RECORDED'], 'TERMINATED') },
  writers: { record: { by: 'party' }, terminate: [{ by: 'controlHolder' }, { by: 'party' }] },
  cites: { record: '2-1-11; 9-2-13; H206', terminate: '9-2-13; 2-1-11; H206' },
  onFlightEnded: (relation) => (relation.state === 'RECORDED' ? { kind: 'terminate', args: {} } : null),
  persist: {
    version: 1,
    check: (next) => {
      if (Object.keys(next.values).length) return 'marsa carries no values';
      const flights = next.parties.filter(p => p.flightId);
      return flights.length >= 2 ? null : 'MARSA needs two flights or more';
    },
  },
});
