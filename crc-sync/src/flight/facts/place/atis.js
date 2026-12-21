'use strict';

// atis, a place fact of one field (`<ICAO>`, V26-PLAN-4A, ADR 0189): what the field's ATIS broadcasts. The world writes
// it, never a controller: crc-sync's ATIS loop (src/atis/loop.js) puts the field ON_AIR with each new broadcast and OFF_AIR
// when the broadcast stops (no ATIS frequency, no weather, no runway in use: atis/on-air.js).
//   ON_AIR   letter, text, key (the content the letter follows, atis/letter.js) and observedAt (the observation's
//            mission time, Zulu ms)
//   OFF_AIR  the last broadcast's values, kept, and offAirAt (wall ms): the letters start at A again after an
//            interruption of more than 12 hours (7110.65 2-9-1 b), so the time survives a crc-sync restart here
// A mission reset keeps the fact (acrossReset): the letters run on "without regard to the beginning of a new day" (2-9-1),
// and the new mission's content takes the next letter. Read with world-reads.js atisOf.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');

const STATES = ['OFF_AIR', 'ON_AIR'];
const LETTER = /^[A-Z]$/;
const CITE = '2-9-1; 2-9-2';
const isTime = (t) => Number.isSafeInteger(t) && t >= 0;
const isText = (s) => typeof s === 'string' && s.length > 0;

function broadcast(fact, args) {
  const bad = checkArgs(args, { required: ['letter', 'key', 'observedAt', 'text'] });
  if (bad) return bad;
  if (!LETTER.test(args.letter)) return refuse('BAD_ARGS', { detail: `letter ${args.letter}` });
  if (!isText(args.key) || !isText(args.text)) return refuse('BAD_ARGS', { detail: 'key and text are non-empty text' });
  if (!isTime(args.observedAt)) return refuse('BAD_ARGS', { detail: 'observedAt is a mission time in ms' });
  const { letter, key, observedAt, text } = args;
  return { state: 'ON_AIR', values: { letter, key, observedAt, text, offAirAt: null } };
}

function offAir(fact, args) {
  const bad = checkArgs(args, { required: ['at'] });
  if (bad) return bad;
  if (!isTime(args.at)) return refuse('BAD_ARGS', { detail: 'at is a wall time in ms' });
  return { state: 'OFF_AIR', values: { ...fact.values, offAirAt: args.at } };
}

const VALUE_KEYS = ['key', 'letter', 'observedAt', 'offAirAt', 'text'];

module.exports = defineFact({
  name: 'atis',
  placeKinds: ['field'],
  acrossReset: true,
  states: STATES,
  initial: () => ({ state: 'OFF_AIR', values: { letter: null, key: null, observedAt: null, text: null, offAirAt: null } }),
  transitions: { broadcast, offAir },
  writers: { broadcast: { by: 'world' }, offAir: { by: 'world' } },
  cites: { broadcast: CITE, offAir: CITE },
  persist: {
    version: 1,
    check(next) {
      const keys = Object.keys(next.values).sort();
      if (keys.join() !== VALUE_KEYS.join()) return `atis carries exactly { ${VALUE_KEYS.join(', ')} }`;
      const { letter, observedAt, offAirAt } = next.values;
      if (letter !== null && !LETTER.test(letter)) return `letter ${letter}`;
      if (next.state === 'ON_AIR' && (letter === null || offAirAt !== null || !isTime(observedAt))) return 'an ON_AIR atis has a letter and an observation, and no offAirAt';
      return null;
    },
  },
});
