'use strict';

// The radarId fact's typed tokens (STATE-MODEL-PLAN-S1 Task 7): RC (radar contact, local; 5-3-7 a) and RTERM (radar
// service terminated, local; 5-1-9 a). `RST` is vfrService's (Task 4).

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('radarId', {
  '^RC$': single('identify'),
  '^RTERM$': single('terminate'),
});
