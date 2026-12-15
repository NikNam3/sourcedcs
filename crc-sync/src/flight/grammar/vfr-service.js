'use strict';

// The vfrService fact's typed tokens (STATE-MODEL-PLAN-S1 Task 4): FF (flight following), CLC / CLB (Class C / B
// service, local), each ended by its X (radar service terminated, 5-1-9 a; radarId's terminate is X RC or an effect) and
// ROS (remain outside and stand by, local). X names the service that is given: X FF in Class C service is refused.

const { grammarOf, single, cancelled } = require('./words.js');
const { subjectFact } = require('../read-subject.js');
const { refuse } = require('../refusal.js');

const SERVICE = Object.freeze({ FF: 'FLIGHT_FOLLOWING', CLC: 'CLASS_C', CLB: 'CLASS_B' });

function terminate(words, ctx) {
  const word = cancelled(words[0]);
  const given = subjectFact(ctx, 'vfrService')?.state;
  const other = Object.keys(SERVICE).find(w => SERVICE[w] === given && w !== word);
  return other ? refuse('BAD_ARGS', { detail: `the service is ${other}` }) : single('terminate')(words);
}

module.exports = grammarOf('vfrService', {
  '^FF$': single('provide', { service: SERVICE.FF }),
  '^CLC$': single('provide', { service: SERVICE.CLC }),
  '^CLB$': single('provide', { service: SERVICE.CLB }),
  '^X (FF|CLC|CLB)$': terminate,
  '^ROS$': single('remainOutside'),
});
