'use strict';

// The rules fact's typed tokens (STATE-MODEL-PLAN-S1 Task 4): IFR (4-2-8), SVFR (7-5-1), X IFR (IFR cancel, local),
// INIT (reported initial, local) and X SVFR (SVFR ends: climb to VFR authorised, 7-5-6). Leaving the surface area is the
// world's `leftSurfaceArea` (14 CFR 91.157), not a typed word.

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('rules', {
  '^IFR$': single('ifr'),
  '^SVFR$': single('svfr'),
  '^X IFR$': single('vfr', { reason: 'cancel' }),
  '^INIT$': single('vfr', { reason: 'initial' }),
  '^X SVFR$': single('vfr', { reason: 'climbToVfr' }),
});
