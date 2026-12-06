'use strict';

// The speed grammar (STATE-MODEL-PLAN-S1 Task 2; 7110.65 5-7).
//   S250[+|-]   assign knots, or greater / or less
//   M82[+|-]    assign Mach .82 (local)
//   RNS         resume normal speed (local; 5-7-4)

const { refuse } = require('../refusal.js');
const { extraWord, tokenKey } = require('./parse-words.js');

const TOKENS = { kt: '^S\\d{3}[+-]?$', mach: '^M\\d{2}[+-]?$', resume: '^RNS$' };

function parse(words) {
  const key = tokenKey(TOKENS, words[0]);
  if (key === null) return refuse('UNKNOWN_TOKEN', { detail: words[0] });
  const extra = extraWord(words, 1);
  if (extra) return extra;
  if (key === 'resume') return { kind: 'resume', args: {} };
  const m = /^[SM](\d+)([+-]?)$/.exec(words[0]);
  const mod = m[2] || null;
  return key === 'kt'
    ? { kind: 'assign', args: { kt: Number(m[1]), mod } }
    : { kind: 'assign', args: { mach: Number(m[1]) / 100, mod } };
}

module.exports = { fact: 'speed', tokens: Object.values(TOKENS), parse };
