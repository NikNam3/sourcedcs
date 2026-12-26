'use strict';

// The speed grammar (STATE-MODEL-PLAN-S1 Task 2; 7110.65 5-7).
//   S250[+|-]   assign knots, or greater / or less
//   M82[+|-]    assign Mach .82 (local)
//   S210 @10    either of them until that mile of the final (5-7-1, 5-7-2)
//   X S         resume normal speed (local; 5-7-4)

const { refuse } = require('../refusal.js');
const { noMoreThan, grammarOf, single } = require('./words.js');

/** `S250+` / `M82-`: the number and the modifier. */
const assign = (unit) => (words) => {
  const m = /^[SM](\d+)([+-]?)$/.exec(words[0]);
  const value = unit === 'kt' ? Number(m[1]) : Number(m[1]) / 100;
  const until = words[1]?.startsWith('@') ? /^@(\d{1,2})$/.exec(words[1]) : undefined;
  if (until === null) return refuse('BAD_ARGS', { detail: `${words[1]}: until which mile of the final, @10` });
  return noMoreThan(words, until ? 2 : 1) ?? { kind: 'assign', args: { [unit]: value, mod: m[2] || null, ...(until ? { untilFinalNm: Number(until[1]) } : {}) } };
};

module.exports = grammarOf('speed', {
  '^S\\d{3}[+-]?$': assign('kt'),
  '^M\\d{2}[+-]?$': assign('mach'),
  '^X S$': single('resume'),
});
