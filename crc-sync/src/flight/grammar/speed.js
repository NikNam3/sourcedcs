'use strict';

// The speed grammar (STATE-MODEL-PLAN-S1 Task 2; 7110.65 5-7).
//   S250[+|-]   assign knots, or greater / or less
//   M82[+|-]    assign Mach .82 (local)
//   RNS         resume normal speed (local; 5-7-4)

const { noMoreThan, grammarOf, single } = require('./words.js');

/** `S250+` / `M82-`: the number and the modifier. */
const assign = (unit) => (words) => {
  const m = /^[SM](\d+)([+-]?)$/.exec(words[0]);
  const value = unit === 'kt' ? Number(m[1]) : Number(m[1]) / 100;
  return noMoreThan(words, 1) ?? { kind: 'assign', args: { [unit]: value, mod: m[2] || null } };
};

module.exports = grammarOf('speed', {
  '^S\\d{3}[+-]?$': assign('kt'),
  '^M\\d{2}[+-]?$': assign('mach'),
  '^RNS$': single('resume'),
});
