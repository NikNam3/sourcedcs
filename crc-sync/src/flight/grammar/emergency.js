'use strict';

// The emergency fact's typed tokens (STATE-MODEL-PLAN-S1 Task 4), all local spellings: MINFUEL, PAN (urgency), MAYDAY
// (distress), NORM (ended). PAN and MAYDAY record the pilot's declaration; a trailing ATC records one by facility
// personnel (10-2-5 a 2, 10-1-1 c).

const { refuse } = require('../refusal.js');
const { grammarOf, single, noMoreThan } = require('./words.js');

/** PAN / MAYDAY [ATC] */
const declare = (level) => (words) => {
  const extra = noMoreThan(words, 2);
  if (extra) return extra;
  if (words.length === 2 && words[1] !== 'ATC') return refuse('BAD_ARGS', { detail: `unexpected ${words[1]}` });
  return { kind: 'declare', args: { level, by: words.length === 2 ? 'personnel' : 'pilot' } };
};

module.exports = grammarOf('emergency', {
  '^MINFUEL$': single('minimumFuel'),
  '^PAN$': declare('URGENCY'),
  '^MAYDAY$': declare('DISTRESS'),
  '^NORM$': single('end'),
});
