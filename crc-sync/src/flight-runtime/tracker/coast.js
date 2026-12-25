'use strict';

// How a track without a return ages (docs/adr/0213). Pure.
//   TRACKED  a return within the last sweeps
//   CST      it coasts: its label moves on along the last course
//   LIST     radar contact is lost; it stands in the Coast list and is drawn no more
//   OVER     off the list: the track is forgotten, the strip stays

/** @param {number} ageMs since the last return @param {number} sweepMs of the slowest radar that could see it */
function stateAt(ageMs, sweepMs, { coastAfterSweeps, listAfterSec, dropAfterSec }) {
  if (ageMs > dropAfterSec * 1000) return 'OVER';
  if (ageMs > listAfterSec * 1000) return 'LIST';
  return ageMs > coastAfterSweeps * sweepMs ? 'CST' : 'TRACKED';
}

module.exports = { stateAt };
