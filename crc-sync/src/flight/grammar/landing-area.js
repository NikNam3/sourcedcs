'use strict';

// The typed words of a ship's landing area, on the ship (facts/place/landing-area.js; CV NATOPS 6.5; short, local words): PREP,
// RDY, FOUL <minutes>, and MINWIND <kt>, the wind down the landing area asked of the bridge.

const { grammarOf, single, withNumber } = require('./words.js');

module.exports = grammarOf('landingArea', {
  '^PREP$': single('prepare'),
  '^RDY$': single('ready'),
  '^FOUL$': withNumber('foul', 'minutes'),
  '^MINWIND$': withNumber('minWind', 'kt'),
});
