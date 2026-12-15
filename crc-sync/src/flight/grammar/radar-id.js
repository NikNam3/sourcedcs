'use strict';

// The radarId fact's typed tokens (STATE-MODEL-PLAN-S1 Task 7): RC (radar contact, local; 5-3-7 a) and X RC (radar
// service terminated, local; 5-1-9 a). A VFR service ends by its own word (vfr-service.js).

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('radarId', {
  '^RC$': single('identify'),
  '^X RC$': single('terminate'),
});
