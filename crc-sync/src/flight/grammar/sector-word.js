'use strict';

// A sector typed by its number alone (`HO 14L`): inside its own Center a sector needs no more than that, as in the FAA's
// Centers; one of another Center is typed whole (`HO H14L`). A sector's Position id is its Center's letter and the number
// (facility/sector-names.js), so the number means the sector with the letter of the hat that types it, and only when that
// one is of the hat's own Facility. Taken where a word can only be a Position (behind HO, FC, MON, PO), never alone:
// `15L` alone is a runway.

const NUMBER = /^\d+[A-Z]?$/;

/** @returns {string} the Position id a number means at `hat`, or the word as it is */
function positionWord(word, { lookups, hat }) {
  if (!hat || !NUMBER.test(word)) return word;
  const id = `${hat[0]}${word}`;
  return lookups.isPosition(id) && lookups.facilityOf(id) === lookups.facilityOf(hat) ? id : word;
}

module.exports = { positionWord };
