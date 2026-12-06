'use strict';

// The rules fact's typed tokens (STATE-MODEL-PLAN-S1 Task 4): IFR (4-2-8), SVFR (7-5-1), CXL (IFR cancel, local) and
// INIT (reported initial, local).

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('rules', {
  '^IFR$': single('ifr'),
  '^SVFR$': single('svfr'),
  '^CXL$': single('vfr', { reason: 'cancel' }),
  '^INIT$': single('vfr', { reason: 'initial' }),
});
