'use strict';

// The one thing a controller has to look at on a ship aircraft (flight-runtime/wire/ship-view.js), or null. Pure.
//   UNIDENTIFIED   it comes down and nobody knows which one it is, while she waits for one she does not see (unlocated.js)
//   MAYBE_ABOARD   she waits for it and does not see it, and one nobody knew has landed since
//   TIME_OFF       its approach time lies in no recovery any more (ship/waiting.js)

const { isUnidentified, isMaybeAboard } = require('./unlocated.js');
const { isTimeOff } = require('../ship/waiting.js');

function markOf(world, aircraft) {
  if (isUnidentified(world, aircraft)) return 'UNIDENTIFIED';
  if (isMaybeAboard(world, aircraft)) return 'MAYBE_ABOARD';
  return isTimeOff(world, aircraft) ? 'TIME_OFF' : null;
}

module.exports = { markOf };
