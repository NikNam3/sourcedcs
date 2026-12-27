'use strict';

// The typed words of a ship's Case, on the ship (facts/place/flying-case.js; CV NATOPS 4.2): CASE 1|2|3 the recovery's, LCASE
// 1|2|3 the launch's.

const { grammarOf, withNumber } = require('./words.js');

module.exports = grammarOf('flyingCase', { '^CASE$': withNumber('recovery', 'case'), '^LCASE$': withNumber('launch', 'case') });
