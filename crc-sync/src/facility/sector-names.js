'use strict';

// How a Center's sectors are named, so that several Centers may have them (docs/adr/0198; the FAA way: a sector number is
// unique inside its Center, and only from outside does the Center belong to the name). A sector is a Position whose
// `positionLetters` begin with a digit: that is its number and layer (`15L`), what its own Center says. Its Position id is
// the Center's letter in front of it (`S15L`), what everybody else says. So
//  - inside a file every sector has the same letter, and the id says the same number as the scope;
//  - across the files no two Centers have the same letter (checks.js), whether their numbers clash today or not.
// Pure. A problem is `<key>: <reason>`.

const LETTER = /^[A-Z]$/;

const isSector = (c, positionId) => /^\d/.test(c.positionLetters[positionId] ?? '');

/** The Center's letter, `[]` for a Facility without sectors. @param {object} c a facility file that passed checkSectorNames */
function sectorLettersOf(c) {
  return [...new Set(c.positions.filter(p => isSector(c, p)).map(p => p[0]))];
}

/** @param {object} c a facility file whose positions and positionLetters are checked @returns {string|null} */
function checkSectorNames(c) {
  const sectors = c.positions.filter(p => isSector(c, p));
  for (const p of sectors) {
    const number = c.positionLetters[p];
    if (!LETTER.test(p.slice(0, -number.length)) || !p.endsWith(number)) return `positionLetters.${p}: a sector's Position id is its Center's letter and its number: a letter and ${number}`;
    if (p[0] !== sectors[0][0]) return `positions: ${sectors[0]} and ${p} are sectors of one Center, so they begin with one letter`;
  }
  return null;
}

module.exports = { checkSectorNames, sectorLettersOf };
