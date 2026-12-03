'use strict';

// The topology never offers a target the rules refuse (docs/wip/DES-ROLES.md §4.2a; ROLES-S6-S7-QUESTIONS, the
// supervisor's default (a) on the tower as a HANDOFF receiver). A HANDOFF's targets are topology.js's
// handoffTargetsFor, filtered by the targets that can hold the replica (facility-rules.js handoffTargetsOf,
// receipt-bay.js canReceive); the PROPOSE then asks the target's grant (board/coordination.js, canTakeCoordination:
// HANDOFF ACCEPT). So a file whose topology names a Position that can hold the replica but whose grant takes no HANDOFF
// would show the controller a target the PROPOSE refuses: start-up refuses that file instead.
//
// The keys handoffTargetsFor reads, and the strip types each carries (the strip type's handoffDirection):
//   departureHandoff[A] names T   (in A's file)   DEPARTURE and BOTH
//   arrivalFrom[T] names A        (in T's file)   ARRIVAL and BOTH
// `tofiPartners` offers no HANDOFF (facility-schema-topology.js checks its pairs against TOFI_COUNTERPARTS) and
// `consolidation` hands a hat, not a Strip; neither is checked here.

const authority = require('./authority');
const { createPermission } = require('./permission');
const { canReceive } = require('./receipt-bay');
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
          if (permission.canMutateAction(target, 'HANDOFF', 'ACCEPT')) continue;
          const offered = _stripTypesOf(key).filter(stripType => canReceive({ bays: baysOf(target), role, stripType }));
          if (!offered.length) continue; // it can hold no replica: the topology never offers it
          const named = key === 'departureHandoff' ? `${key}.${own} names ${target}` : `${key}.${own} names ${asList(entry).join(', ')}`;
          return `${fileOf(facilityId)}: ${named}, but ${target} (${role}) takes no HANDOFF, so the topology would offer it ` +
            `${offered.join(', ')} Strips that the PROPOSE refuses (DES-ROLES §4.2a): remove the entry, or the Bays that receive them`;
        }
      }
    }
  }
  return null;
}

module.exports = { checkTopologyGrants };
