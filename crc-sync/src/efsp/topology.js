'use strict';

// The topology between Facilities, read off the facility files (docs/adr/0172 §4, docs/wip/DES-ROLES.md §4.2, §4.2a):
// where a Position hands a departure or an arrival, its TOFI partners, who is offered its hat. Built by
// facility-config.js beside the directory (after every load, setFacilityConfig and setRangePositionIds) from configs
// facility-schema-topology.js has checked, so every id named here is a Position some Facility has.
//
// A HANDOFF by an acting Position on a Strip whose strip type coordinates in `direction`:
//   DEPARTURE  departureHandoff[acting];
//   ARRIVAL    every Position P of any Facility whose arrivalFrom[P] names acting, in display order, then file order;
//   BOTH       the departure targets, then the arrival targets not already named.
// Several targets are the controller's choice; this module never picks one.

const { asList } = require('./facility-schema-topology');
const { receivedStripTypes } = require('./receipt-bay');

const { HANDOFF_DIRECTIONS: DIRECTIONS } = require('./authority');
const _own = (o, k) => o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

/**
 * @param {Map<string, object>} configs  every Facility, by id, in display order (RANGES last)
 * @param {{roleOf: Function, facilityOf: Function}} directory  facility-directory.js, built from `configs`
 * @param {{derivedFacilityIds?: Iterable<string>}} [opts]  Facilities with no file (RANGES): displayOrder null on the wire
 */
function createTopology(configs, directory, { derivedFacilityIds = [] } = {}) {
  const derived = new Set(derivedFacilityIds);
  const at = (positionId) => ({ facilityId: directory.facilityOf(positionId), positionId });
  const configOf = (positionId) => configs.get(directory.facilityOf(positionId)) || null;
  const listAt = (positionId, key) => {
    const config = configOf(positionId);
    return config && _own(config[key], positionId) ? [...asList(config[key][positionId])] : [];
  };

  function _departureTargets(acting) { return listAt(acting, 'departureHandoff').map(at); }

  function _arrivalTargets(acting) {
    const targets = [];
    for (const [facilityId, config] of configs) {
      const arrivalFrom = config.arrivalFrom || {};
      for (const positionId of config.positions) {
        if (_own(arrivalFrom, positionId) && arrivalFrom[positionId].includes(acting)) targets.push({ facilityId, positionId });
      }
    }
    return targets;
  }

  /**
   * @param {string} actingPositionId
   * @param {'DEPARTURE'|'ARRIVAL'|'BOTH'} direction  the strip type's handoffDirection
   * @returns {{facilityId:string, positionId:string}[]} every Position the acting one may hand a Strip to; [] for none
   */
  function handoffTargetsFor(actingPositionId, direction) {
    if (!DIRECTIONS.includes(direction)) throw new Error(`topology: unknown handoff direction ${JSON.stringify(direction)} (one of ${DIRECTIONS.join(', ')})`);
    if (direction === 'DEPARTURE') return _departureTargets(actingPositionId);
    if (direction === 'ARRIVAL') return _arrivalTargets(actingPositionId);
    const both = _departureTargets(actingPositionId);
    for (const t of _arrivalTargets(actingPositionId)) if (!both.some(b => b.positionId === t.positionId)) both.push(t);
    return both;
  }

  /** @returns {{facilityId:string, positionId:string}[]} the Position's TOFI partners, from its file's tofiPartners */
  function tofiPartnersOf(positionId) { return listAt(positionId, 'tofiPartners').map(at); }

  /** @returns {string[]} who is offered the Position's hat, in order (its consolidation list, any Facility's ids) */
  function hatCandidatesOf(positionId) { return listAt(positionId, 'consolidation'); }

  const _lists = (map) => Object.fromEntries(Object.entries(map || {}).map(([k, v]) => [k, [...asList(v)]]));

  /** The snapshot's `facilityTopology`: every Facility in display order, RANGES last with displayOrder null; each Position's role and `receives`; a carrier's `approachButtons`. */
  function wireTopology() {
    return [...configs].map(([facilityId, config]) => ({
      facilityId,
      displayOrder: derived.has(facilityId) ? null : config.displayOrder,
      // A Facility with no file (RANGES, its Positions derived from the airspaces): the client reads this, never the id.
      derived: derived.has(facilityId),
      // `receives`: the strip types the Position can take as a HANDOFF receipt (receipt-bay.js, handoffTargets' rule).
      positions: config.positions.map(positionId => ({
        positionId, role: directory.roleOf(positionId),
        receives: receivedStripTypes({ bays: (config.bays && config.bays[positionId]) || [], role: directory.roleOf(positionId) }),
      })),
      departureHandoff: _lists(config.departureHandoff),
      arrivalFrom: _lists(config.arrivalFrom),
      tofiPartners: _lists(config.tofiPartners),
      consolidation: _lists(config.consolidation),
      receivers: JSON.parse(JSON.stringify(config.receivers || {})),
      // The radio button each carrier approach lane is worked on (facility-schema-carrier.js); {} for any other Facility.
      approachButtons: { ...(config.approachButtons || {}) },
    }));
  }

  return { handoffTargetsFor, tofiPartnersOf, hatCandidatesOf, wireTopology };
}

module.exports = { createTopology, DIRECTIONS };
