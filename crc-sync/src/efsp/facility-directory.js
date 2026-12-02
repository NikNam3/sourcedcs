'use strict';

// Who is where, across every Facility (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.2): a Position's role and Facility,
// and the Positions holding a role in a Facility. Built from the loaded configs by facility-config.js after every load,
// setFacilityConfig and setRangePositionIds; Position ids are unique across the files (facility-files.js), so each
// question has one answer.
//
// There is deliberately no singular "the Position with role X": several Positions may share a role (the carrier's two
// CV_APP lanes, a second tower), and a rule that silently picked one would be the failure DES-ROLES §3 lesson 2 names.
// A caller that needs one Position resolves it from configuration: receiverFor reads the facility files' `receivers`
// (docs/adr/0172 §3); the topology comes in a later slice.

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

  /** The facility file's `receivers` entry for (sender, role), or undefined (facility-schema-receivers.js checks the shape). */
  function _entry(facilityId, fromPositionId, role) {
    const config = configs.get(facilityId);
    const byRole = config && config.receivers && Object.prototype.hasOwnProperty.call(config.receivers, fromPositionId) ? config.receivers[fromPositionId] : null;
    return byRole && Object.prototype.hasOwnProperty.call(byRole, role) ? byRole[role] : undefined;
  }

  /**
   * The Position a transfer from `fromPositionId` to `role` lands on, in the Facility only (docs/adr/0172 §3): the file's
   * `receivers` entry when it has one (`{ positionId }` for one id, `{ choices }` for the controller's pick, `{ alternate }`
   * for a rotation in feed order), else the one Position with the role (`{ positionId }`). Null when the Facility has
   * none of the role, or several and no entry: never a pick. Start-up (checkTransfers) makes sure every transfer a rule
   * makes has an answer.
   * @returns {{positionId:string}|{choices:string[]}|{alternate:string[]}|null}
   */
  function receiverFor(facilityId, fromPositionId, role) {
    const entry = _entry(facilityId, fromPositionId, role);
    if (typeof entry === 'string') return { positionId: entry };
    if (Array.isArray(entry)) return { choices: [...entry] };
    if (entry && Array.isArray(entry.alternate)) return { alternate: [...entry.alternate] };
    const holders = positionsWithRole(facilityId, role);
    return holders.length === 1 ? { positionId: holders[0] } : null;
  }

  /**
   * The rotation `role` is fed in, in the Facility: the `alternate` list its senders name (one list for every sender,
   * checkTransfers), or null when none names one.
   * @returns {string[]|null}
   */
  function feedOrder(facilityId, role) {
    const config = configs.get(facilityId);
    const lists = new Set();
    for (const byRole of Object.values((config && config.receivers) || {})) {
      const entry = byRole && byRole[role];
      if (entry && Array.isArray(entry.alternate)) lists.add(JSON.stringify(entry.alternate));
    }
    if (lists.size > 1) throw new Error(`facility-directory: ${facilityId} feeds role ${role} in ${lists.size} different orders (receivers); start-up should have refused it`);
    return lists.size ? JSON.parse([...lists][0]) : null;
  }

  return { roleOf, facilityOf, positionsWithRole, hasRole, receiverFor, feedOrder };
}

module.exports = { createFacilityDirectory };
