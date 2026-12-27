'use strict';

// Whose radars a strip's track is made of (docs/adr/0213; the human, 2026-12-24): those of the Facility that controls the
// flight, and while it is handed to another Facility that one's too, as the receiver's own computer has found the target by
// then (JO 7110.311B 5-2-2 note). Whoever works the controlling Position looks through the radars of every Facility they work: a
// flight they hand from one of their own Positions to another does not leave their sight (human, 2026-12-27).

const { controlPositions } = require('../adapters/track-control.js');

/**
 * @param {{ facilityOf(pos): string|null, positionsOf(facilityId): string[] }} directory @param {(pos) => boolean} staffed
 * @param {(pos) => string[]} holderHats every Position of whoever works `pos` (staffing.js)
 * @returns {(world, flight) => string[]} [] when nobody controls it or nobody works at the Facility that does: nobody looks
 *   at a radar there, and the strip follows its aircraft (the automatic Centers, docs/adr/0194)
 */
function createWhoseRadars({ directory, staffed, holderHats }) {
  const isWorked = (facilityId) => directory.positionsOf(facilityId).some(staffed);
  return (world, flight) => {
    const positions = controlPositions(world, flight);
    const [holder, ...others] = positions.map(directory.facilityOf);
    if (!holder || !isWorked(holder)) return [];
    const theirs = holderHats(positions[0]).map(directory.facilityOf);
    return [...new Set([holder, ...others.filter(f => f && isWorked(f)), ...theirs])];
  };
}

module.exports = { createWhoseRadars };
