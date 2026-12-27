'use strict';

// The typed words of a ship's numbers, on the ship (facts/place/ship-numbers.js):
//   MRAD 200 · X MRAD   the marshal radial, by hand or following her      DRAD 020 · X DRAD   the departure reference radial
//   DIV LTAG · X DIV LTAG   a divert field

const { grammarOf, single, withNumber, missingWord, noMoreThan } = require('./words.js');

const divert = (on) => (words) => missingWord(words, 1, 'field') ?? noMoreThan(words, 2) ?? { kind: 'divert', args: { field: words[1], on } };

module.exports = grammarOf('shipNumbers', { '^MRAD$': withNumber('marshal', 'deg'), '^X MRAD$': single('follow'), '^DRAD$': withNumber('departure', 'deg'),
  '^X DRAD$': single('departure', { deg: null }), '^DIV$': divert(true), '^X DIV$': divert(false) });
