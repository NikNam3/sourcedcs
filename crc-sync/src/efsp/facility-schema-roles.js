'use strict';

// The facility file's role and order keys (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.1, §4.5): every Position has a
// role of the closed vocabulary (authority/roles.js), and the Facility a display order. Pure; facility-schema.js
// calls it after the required-key and class checks. Uniqueness of displayOrder across files is facility-config.js's
// (it needs every file).

const { FILE_ROLES, isFileRole } = require('./authority/roles');

/**
 * @param {{positions: string[], positionRoles: object, displayOrder: number}} candidate  a facility file whose required
 *   keys have their types already
 * @returns {string|null} null when fine, else the reason
 */
function checkRolesAndOrder(candidate) {
  if (!Number.isInteger(candidate.displayOrder) || candidate.displayOrder < 1) {
    return `displayOrder must be a positive integer, not ${JSON.stringify(candidate.displayOrder)}`;
  }
  const positions = new Set(candidate.positions);
  for (const positionId of candidate.positions) {
    if (!Object.prototype.hasOwnProperty.call(candidate.positionRoles, positionId)) return `positionRoles has no role for Position ${positionId}`;
    const role = candidate.positionRoles[positionId];
    if (!isFileRole(role)) return `positionRoles.${positionId} is ${JSON.stringify(role)}, not a role (one of ${FILE_ROLES.join(', ')})`;
  }
  for (const positionId of Object.keys(candidate.positionRoles)) {
    if (!positions.has(positionId)) return `positionRoles names unknown Position ${positionId}`;
  }
  return null;
}

module.exports = { checkRolesAndOrder };
