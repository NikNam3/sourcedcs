'use strict';

// The release switch's typed words, on a runway-end place (STATE-MODEL-PLAN-S2 questions.md Q9; facts/place/
// release-switch.js; DES §6.2, §11b: short, local words): HFR sets REQUIRED (every departure off this end waits for the
// release owner's release, 4-3-4 b; H202), X HFR sets the standing release (4-3-4 a; H202). The subject is the end's
// place id (`LTAG/23`); only its release owner may (the fact's writer rule).

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('releaseSwitch', {
  '^HFR$': single('set', { mode: 'REQUIRED' }),
  '^X HFR$': single('set', { mode: 'AUTO' }),
});
