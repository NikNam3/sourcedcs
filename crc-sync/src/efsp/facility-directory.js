'use strict';

// Who is where, across every Facility (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.2): a Position's role and Facility,
// and the Positions holding a role in a Facility. Built from the loaded configs by facility-config.js after every load,
// setFacilityConfig and setRangePositionIds; Position ids are unique across the files (facility-files.js), so each
// question has one answer.
//
// There is deliberately no singular "the Position with role X": several Positions may share a role (the carrier's two
// CV_APP lanes, a second tower), and a rule that silently picked one would be the failure DES-ROLES §3 lesson 2 names.
// A caller that needs one Position resolves it from configuration (the receivers and topology of later slices).

/**
 * @param {Map<string, {positions: string[], positionRoles?: object}>} configs  every Facility's config, by id
 * @param {{derivedRoles?: Record<string, string>}} [opts]  the role of every Position of a derived Facility, which
 *   has no positionRoles of its own (RANGES: RANGE)
 */
function createFacilityDirectory(configs, { derivedRoles = {} } = {}) {
  const roleAt = new Map();
  const facilityAt = new Map();
  const byFacility = new Map(); // facilityId -> Map<role, positionId[]>
  for (const [facilityId, config] of configs) {
    const roles = new Map();
    for (const positionId of config.positions) {
      const role = derivedRoles[facilityId] ?? (config.positionRoles || {})[positionId] ?? null;
      roleAt.set(positionId, role);
      facilityAt.set(positionId, facilityId);
      if (role !== null) roles.set(role, [...(roles.get(role) || []), positionId]);
    }
    byFacility.set(facilityId, roles);
  }

  /** @returns {string|null} the Position's role, null for a Position no Facility has */
  function roleOf(positionId) { return roleAt.get(positionId) ?? null; }

  /** @returns {string|null} the Facility holding the Position, null for none */
  function facilityOf(positionId) { return facilityAt.get(positionId) ?? null; }

  /** @returns {string[]} every Position with `role` in the Facility, in its file's order; [] for none */
  function positionsWithRole(facilityId, role) {
    const roles = byFacility.get(facilityId);
    return roles ? [...(roles.get(role) || [])] : [];
  }

  /** @returns {boolean} whether the Facility has a Position with `role` */
  function hasRole(facilityId, role) { return positionsWithRole(facilityId, role).length > 0; }

  return { roleOf, facilityOf, positionsWithRole, hasRole };
}

module.exports = { createFacilityDirectory };
