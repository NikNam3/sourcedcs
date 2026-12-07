'use strict';

// The runway status's typed words, on a runway place (STATE-MODEL-PLAN-S2 questions.md Q9; facts/place/runway-status.js,
// local: ADR 0061, ADR 0068, EFSP guide §9.7 rules 1-2; DES §11b: short, local words): OPEN, CLSD (closed), WORKS
// (suspended for works), INSP (suspended for inspection). Which edges are legal is the fact's (works reopen only after an
// inspection); only the runway's owner may.

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('runwayStatus', {
  '^OPEN$': single('set', { status: 'OPEN' }),
  '^CLSD$': single('set', { status: 'CLOSED' }),
  '^WORKS$': single('set', { status: 'SUSPENDED_WORKS' }),
  '^INSP$': single('set', { status: 'SUSPENDED_INSPECTION' }),
});
