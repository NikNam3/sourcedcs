'use strict';

// The topology never offers a target the rules refuse (docs/wip/DES-ROLES.md §4.2a; ROLES-S6-S7-QUESTIONS, the
// supervisor's default (a) on the tower as a HANDOFF receiver, and the human's ruling of 2026-12-03 that a tower takes
// the Center's arrival). A HANDOFF's targets are topology.js's handoffTargetsFor, filtered by the targets that can hold
// the replica (facility-rules.js handoffTargetsOf, receipt-bay.js canReceive); the PROPOSE then asks the target's grant
// (board/coordination.js, canTakeCoordination: HANDOFF ACCEPT), and the replica is minted in the state
// authority's replicaOnReceipt names. So a file whose topology names a Position that can hold the replica but whose
// grant takes no HANDOFF, or whose role does not work the state the replica lands in (a tower handed an OVERFLIGHT at
// INBOUND, AP's and CTR's state), would show the controller a target the rules then strand: start-up refuses that file.
// CTR in a tower's `arrivalFrom` passes: LC takes a HANDOFF (civil-atc.js) and its ARRIVAL replica is HANDED_TO_TOWER.
// A target that could hold the replica but has no Coordination Bay is refused too: the PROPOSE mints the replica there
// and refuses without one (board/coordination.js), so handoffTargets (receipt-bay.js canReceive) would never offer it.
//
// The keys handoffTargetsFor reads, and the strip types each carries (the strip type's handoffDirection):
//   departureHandoff[A] names T   (in A's file)   DEPARTURE and BOTH
//   arrivalFrom[T] names A        (in T's file)   ARRIVAL and BOTH
// `tofiPartners` offers no HANDOFF (facility-schema-topology.js checks its pairs against TOFI_COUNTERPARTS); here only its
// partners' Coordination Bay is checked, since a TOFI lands there. And
// `consolidation` hands a hat, not a Strip; neither is checked here.

const authority = require('./authority');
const { createPermission } = require('./permission');
const { canHoldReplica, hasCoordinationBay } = require('./receipt-bay');
const { replicaOnReceipt, stateOwners, COORDINATION_ELIGIBLE_STATES } = authority;
const { asList } = require('./facility-schema-topology');

const CARRIES = Object.freeze({ departureHandoff: ['DEPARTURE', 'BOTH'], arrivalFrom: ['ARRIVAL', 'BOTH'] });

const _isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The coordinated strip types a key carries, in the authority's order. */
function _stripTypesOf(key) {
  return authority.stripTypeNames().filter(s => CARRIES[key].includes(authority.handoffDirectionOf(s)));
}

/**
 * @param {Map<string, object>} configs  every loaded Facility, by id (RANGES included)
 * @param {{roleOf: Function, facilityOf: Function, positionsWithRole: Function, receiverFor: Function}} directory
 *   facility-directory.js over `configs`
 * @param {{fileOf?: (facilityId: string) => string}} [opts]  the file a Facility was read from, for the message
 * @returns {string|null} the first topology entry that would offer a target its grant refuses, or null
 */
function checkTopologyGrants(configs, directory, { fileOf = (id) => id } = {}) {
  const classOf = (positionId) => {
    const config = configs.get(directory.facilityOf(positionId));
    return (config && config.positionClasses && config.positionClasses[positionId]) || null;
  };
  const permission = createPermission({ classOf, directory: { ...directory, tofiPartnersOf: () => [] } });
  const baysOf = (positionId) => {
    const config = configs.get(directory.facilityOf(positionId));
    return (config && config.bays && config.bays[positionId]) || [];
  };

  for (const [facilityId, config] of configs) {
    for (const key of Object.keys(CARRIES)) {
      const map = _isObject(config[key]) ? config[key] : {};
      for (const [own, entry] of Object.entries(map)) {
        // departureHandoff names the receivers; arrivalFrom's key is the receiver and names its senders.
        const receivers = key === 'departureHandoff' ? asList(entry) : [own];
        for (const target of receivers) {
          const role = directory.roleOf(target);
          const bays = baysOf(target);
          const offered = _stripTypesOf(key).filter(stripType => canHoldReplica({ bays, role, stripType }));
          if (!offered.length) continue; // it can hold no replica: the topology never offers it
          const named = key === 'departureHandoff' ? `${key}.${own} names ${target}` : `${key}.${own} names ${asList(entry).join(', ')}`;
          const fix = 'remove the entry, or the Bays that receive them';
          if (!permission.canMutateAction(target, 'HANDOFF', 'ACCEPT')) {
            return `${fileOf(facilityId)}: ${named}, but ${target} (${role}) takes no HANDOFF, so the topology would offer it ` +
              `${offered.join(', ')} Strips that the PROPOSE refuses (DES-ROLES §4.2a): ${fix}`;
          }
          const minted = offered.map(stripType => ({ stripType, as: replicaOnReceipt(role, stripType, COORDINATION_ELIGIBLE_STATES[stripType]) }));
          const unworked = minted.filter(m => !stateOwners(m.as.stripType, m.as.state).includes(role));
          if (unworked.length) {
            return `${fileOf(facilityId)}: ${named}, but ${target} (${role}) does not work ` +
              `${unworked.map(m => `${m.as.stripType} at ${m.as.state}`).join(', ')}, the state its ` +
              `${unworked.map(m => m.stripType).join(', ')} replica would land in (DES-ROLES §4.2a): ${fix}`;
          }
          if (!hasCoordinationBay(bays)) {
            return `${fileOf(facilityId)}: ${named}, but ${target} (${role}) has no Coordination Bay (a Bay with view ` +
              `'coordination'), so the PROPOSE would refuse the ${offered.join(', ')} Strips its Bays could hold and the ` +
              `topology never offers it (DES-ROLES §4.2a): give ${target} a Coordination Bay, or ${fix}`;
          }
        }
      }
    }
    // A TOFI lands in the partner's Coordination Bay too (board/tofi.js refuses without one): never name a partner
    // that has none.
    const tofi = _isObject(config.tofiPartners) ? config.tofiPartners : {};
    for (const [own, entry] of Object.entries(tofi)) {
      for (const partner of asList(entry)) {
        if (hasCoordinationBay(baysOf(partner))) continue;
        return `${fileOf(facilityId)}: tofiPartners.${own} names ${partner}, but ${partner} (${directory.roleOf(partner)}) has ` +
          `no Coordination Bay (a Bay with view 'coordination'), so a TOFI to it is refused (DES-ROLES §4.2a): give ${partner} ` +
          `a Coordination Bay, or remove it from the entry`;
      }
    }
  }
  return null;
}

module.exports = { checkTopologyGrants };
