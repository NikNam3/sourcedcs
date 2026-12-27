'use strict';

// How a Center's sectors are named, so that several Centers may have them (docs/adr/0198, 0206; the FAA way: a sector number
// is unique inside its Center, and only from outside does the Center belong to the name). A sector is a Position whose
// `positionLetters` begin with a digit: that is its number and layer (`15L`), what its own Center says. Its Position id is
// the Center's four-letter code (its FIR's, as EUROCONTROL's charts name sectors) in front of it (`LTAA15L`), what
// everybody else says. So
//  - inside a file every sector has the same code, and the id says the same number as the scope;
//  - across the files no two Centers have the same code (checks.js), whether their numbers clash today or not.
// Pure. A problem is `<key>: <reason>`.

const CODE = /^[A-Z]{4}$/;
const NUMBER = /\d+[A-Z]?$/;

const isSector = (c, positionId) => /^\d/.test(c.positionLetters[positionId] ?? '');

/** A Position id without a sector's number: the Center's code of a sector's. @param {string} positionId */
const centerCodeOf = (positionId) => positionId.replace(NUMBER, '');

/** The Center's code, `[]` for a Facility without sectors. @param {object} c a facility file that passed checkSectorNames */
function sectorCodesOf(c) {
  return [...new Set(c.positions.filter(p => isSector(c, p)).map(centerCodeOf))];
}

/** @param {object} c a facility file whose positions and positionLetters are checked @returns {string|null} */
function checkSectorNames(c) {
  const sectors = c.positions.filter(p => isSector(c, p));
  for (const p of sectors) {
    const number = c.positionLetters[p];
    if (!CODE.test(p.slice(0, -number.length)) || !p.endsWith(number)) return `positionLetters.${p}: a sector's Position id is its Center's code and its number: four letters and ${number}`;
    if (centerCodeOf(p) !== centerCodeOf(sectors[0])) return `positions: ${sectors[0]} and ${p} are sectors of one Center, so they begin with one code`;
  }
  return null;
}

module.exports = { checkSectorNames, sectorCodesOf };
