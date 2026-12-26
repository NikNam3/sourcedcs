'use strict';

// Which automatic Position does the work at a Position: itself, or, for an empty Position of a field with nobody up its ladder, the automatic
// Center that covers the field's approach (approach-cover.js, H284; 7110.65 4-3-4). Read when asked.

const { ROLES } = require('../facility/roles.js');

/**
 * @param {{ directory: { facilityOf, positionsOf, roleOf }, whoWorks: (pos) => string, coverOf: (pos) => string[] }} d
 * @returns {(pos: string) => string|null} null: a human works it, or nobody does
 */
function createWorkedBy({ directory, whoWorks, coverOf }) {
  return (pos) => {
    const who = whoWorks(pos);
    if (who === 'AUTOMATIC') return pos;
    if (who === 'HUMAN') return null;
    const approaches = directory.positionsOf(directory.facilityOf(pos)).filter(p => directory.roleOf(p) === ROLES.AP);
    const centers = [...new Set(approaches.flatMap(coverOf))];
    return centers.length === 1 && whoWorks(centers[0]) === 'AUTOMATIC' ? centers[0] : null;
  };
}

module.exports = { createWorkedBy };
