'use strict';

// Whose radars a strip's track is made of (docs/adr/0213; the human, 2026-12-24): those of the Facility that controls the
// flight, and while it is handed to another Facility that one's too, as the receiver's own computer has found the target by
// then (JO 7110.311B 5-2-2 note).

const { controlPositions } = require('../adapters/track-control.js');

/**
 * @param {{ facilityOf(pos): string|null, positionsOf(facilityId): string[] }} directory @param {(pos) => boolean} staffed
 * @returns {(world, flight) => string[]} [] when nobody controls it or nobody works at the Facility that does: nobody looks
 *   at a radar there, and the strip follows its aircraft (the automatic Centers, docs/adr/0194)
 */
function createWhoseRadars({ directory, staffed }) {
  const isWorked = (facilityId) => directory.positionsOf(facilityId).some(staffed);
  return (world, flight) => {
    const [holder, ...others] = controlPositions(world, flight).map(directory.facilityOf);
    if (!holder || !isWorked(holder)) return [];
    return [...new Set([holder, ...others.filter(f => f && isWorked(f))])];
  };
}

module.exports = { createWhoseRadars };
