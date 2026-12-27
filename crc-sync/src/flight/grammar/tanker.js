'use strict';

// The typed word of a recovery tanker's fact, on the ship aircraft (facts/ship-aircraft/tanker.js). Who refuels from it: relations.js.
//   SOUR                              its hose does not work

const { grammarOf, single } = require('./words.js');

module.exports = grammarOf('tanker', { '^SOUR$': single('sour') });
