'use strict';

// The typed word of a ship's Delta, on the ship (facts/place/delta.js; CV NATOPS 6.4.9): DELTA <minutes>.

const { grammarOf, withNumber } = require('./words.js');

module.exports = grammarOf('delta', { '^DELTA$': withNumber('give', 'minutes') });
