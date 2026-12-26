'use strict';

// Which end of each runway DCS does not land its aircraft on, as seen (docs/adr/0218): it uses one end at a time, by no rule we know,
// and no script function tells which. An end it said yes to and then did not land on is refused; where it landed, the other end is.
// The newest counts, so one end of a runway is always open. Kept until the next mission, in memory: a restart of crc-sync forgets it.

/** @param {{ runwayEnds(end): string[] }} directory the facility directory: both ends of the pavement of `end` */
function createLandingEnds(directory) {
  const refused = new Map(); // both ends of a runway -> the one refused
  const note = (runway, end) => { if (end !== undefined) refused.set([...runway].sort().join(' '), end); };

  return {
    /** DCS did not land one on `end`, and nothing else explains it. */
    refuses: (end) => note(directory.runwayEnds(end), end),
    /** DCS landed one on `end`. */
    lands: (end) => note(directory.runwayEnds(end), directory.runwayEnds(end).find(e => e !== end)),
    /** @returns {string[]} the ends it does not land on, at every field */
    refused: () => [...refused.values()],
    clear: () => refused.clear(),
  };
}

module.exports = { createLandingEnds };
