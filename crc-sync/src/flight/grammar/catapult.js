'use strict';

// The typed words of one catapult, on the catapult (facts/place/catapult.js; CV NATOPS 5.2; short, local words): LCH it may
// launch, SEC it is secured.

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('catapult', { '^LCH$': single('launch'), '^SEC$': single('secure') });
