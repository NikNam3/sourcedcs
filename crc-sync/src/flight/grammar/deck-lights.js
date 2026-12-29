'use strict';

// The typed word of a ship's deck lights, on the ship (facts/place/deck-lights.js): LIGHTS AUTO|OFF|NAV|LAUNCH|RECOVERY.

const { grammarOf, extraWord, missingWord, noMoreThan } = require('./words.js');

const KINDS = Object.freeze(['AUTO', 'OFF', 'NAV', 'LAUNCH', 'RECOVERY']);
const lights = (words) => missingWord(words, 1, KINDS.join(', ')) ?? noMoreThan(words, 2)
  ?? (KINDS.includes(words[1]) ? { kind: words[1].toLowerCase(), args: {} } : extraWord(words[1]));

module.exports = grammarOf('deckLights', { '^LIGHTS$': lights });
