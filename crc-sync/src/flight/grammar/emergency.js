'use strict';

// The emergency fact's typed tokens (STATE-MODEL-PLAN-S1 Task 4), all local spellings: MINFUEL, PAN (urgency), MAYDAY
// (distress), each ended by its X; X names what stands (X PAN in distress is refused). PAN and MAYDAY record the pilot's declaration; a trailing ATC records one by facility
// personnel (10-2-5 a 2, 10-1-1 c).

const { refuse } = require('../refusal.js');
const { grammarOf, single, noMoreThan, cancelled } = require('./words.js');
const { subjectFact } = require('../read-subject.js');

const STATE = Object.freeze({ MINFUEL: 'MINIMUM_FUEL', PAN: 'URGENCY', MAYDAY: 'DISTRESS' });

/** PAN / MAYDAY [ATC] */
const declare = (level) => (words) => {
  const extra = noMoreThan(words, 2);
  if (extra) return extra;
  if (words.length === 2 && words[1] !== 'ATC') return refuse('BAD_ARGS', { detail: `unexpected ${words[1]}` });
  return { kind: 'declare', args: { level, by: words.length === 2 ? 'personnel' : 'pilot' } };
};

/** X MINFUEL / X PAN / X MAYDAY */
function end(words, ctx) {
  const word = cancelled(words[0]);
  const stands = subjectFact(ctx, 'emergency')?.state;
  const other = Object.keys(STATE).find(w => STATE[w] === stands && w !== word);
  return other ? refuse('BAD_ARGS', { detail: `it is ${other}` }) : single('end')(words);
}

module.exports = grammarOf('emergency', {
  '^MINFUEL$': single('minimumFuel'),
  '^PAN$': declare('URGENCY'),
  '^MAYDAY$': declare('DISTRESS'),
  '^X (MINFUEL|PAN|MAYDAY)$': end,
});
