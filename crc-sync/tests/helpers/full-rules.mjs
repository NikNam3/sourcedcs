// A complete `rules` object for a BoardStore built in a unit test (ARCH-D5): every rule the Board reads, each
// defaulting to the neutral answer (the one the Board gave when the rule was absent), with the test's own rules
// laid over it. `fullRules({ isStaffed: () => true })`. The name list is src/efsp/required-rules.js.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { REQUIRED_RULES } = require('../../src/efsp/required-rules.js');
const coordination = require('../../src/efsp/coordination.js');

// The shipped facility config and its permission predicates, built on first use (after the test set its env).
let _shipped = null;
function shipped() {
  if (!_shipped) {
    const facilityConfig = require('../../src/efsp/facility-config.js').createFacilityConfig();
    const permission = require('../../src/efsp/permission.js');
    _shipped = { facilityConfig, permission: permission.createPermission({ classOf: facilityConfig.getPositionClass, directory: permission.directoryOf(facilityConfig) }) };
  }
  return _shipped;
}

// A Position with every Bay: a fixture's Bay ids are arbitrary, so the "is this one of the Position's Bays" check passes.
class EveryBay extends Array { some() { return true; } }

export const DEFAULT_RULES = {
  activeMarsaFor: () => null,
  airspaceFor: () => null,
  regimeLocation: () => ({ located: false, inside: [], unknown: [] }),
  releaseFor: () => null, // docs/adr/0174: no release store, the takeoff gate's AUTO default (nla.js)
  aitAuthorized: false,
  bayDescriptor: () => null,
  bayExists: () => true,
  bayForImpliedState: () => null,
  bayHoldsStripType: () => null,
  bayImpliesState: () => null,
  baysFor: () => new EveryBay(),
  canActOnState: () => true,
  canCreateStripType: () => true,
  canMutate: () => true,
  canMutateAction: () => true,
  canRecordCarrierHandoff: () => false,
  canHandOffToFinal: () => false,
  canRecordFinalCall: () => false,
  conversionFor: () => null,
  carrierAppendFlight: () => null,
  correlationHolderOfTrack: () => null,
  bindTrackOnStart: () => null,
  endTrackBinding: () => null,
  carrierApplyEffect: () => ({ ok: true }),
  carrierCase: () => null,
  isAfloat: () => false,
  carrierInStack: () => true,
  carrierCaseOf: () => null,
  carrierLaneFor: () => null,
  carrierRetireFlight: () => null,
  carrierHandoffs: {},
  computeNla: () => null,
  controlAxisFor: () => null,
  coordinationBayFor: () => null,
  coordinationEffect: () => null,
  coordinationEligibleState: (stripType) => coordination.coordinationEligibleState(stripType),
  consolidatedAt: () => null,
  handBackTo: () => null,
  divertDestinationFor: (text) => ({ kind: 'OTHER', code: String(text || '').toUpperCase() }),
  drainMarsaRegimeWrites: () => [],
  facilityId: null,
  formationEligibility: (stripType) => require('../../src/efsp/authority').formationEligibility(stripType),
  runwayStatusFor: () => null,
  fieldAirport: () => null, // docs/adr/0126
  handBackTargetsFor: () => null,
  // DES-ROLES §4.2a: production's rule (facility-rules.js handoffTargetsOf: the topology, then receipt-bay.js's
  // canReceive) over the shipped files, so a shipped Position hands off as it does live.
  handoffTargets: (actingPositionId, stripType) =>
    require('../../src/efsp/facility-rules.js').handoffTargetsOf(shipped().facilityConfig)(actingPositionId, stripType),
  isBlockVisible: () => true,
  isStaffed: () => false,
  isSelfCoordinated: () => false,
  isValidStripType: () => true,
  isValidState: () => true,
  liveStripsForFlightData: () => 0,
  marsaInterlockFor: () => null,
  mayActBesideOwner: () => false,
  isAirspaceUsingAgency: () => false,
  peerBoard: () => null,
  // The rules name roles (DES-ROLES §4.2): the shipped files' roles, so a shipped Position id answers as it does live.
  roleOf: (positionId) => shipped().facilityConfig.roleOf(positionId),
  // docs/adr/0172 §3: the shipped files' receiver in the sender's own Facility, so a shipped Position hands off as it does live.
  receiverFor: (from, role) => {
    const { facilityConfig } = shipped();
    const facilityId = facilityConfig.facilityOf(from);
    return facilityId ? facilityConfig.receiverFor(facilityId, from, role) : null;
  },
  resolveBlockTarget: () => null,
  retireMarsaForFlightData: () => null,
  sfaFrequencyFor: () => null,
  sfaRackFor: () => null,
  sfaRackWithoutFrequency: () => false,
  tofiCounterparts: (positionId) => shipped().permission.tofiCounterparts(positionId),
  tofiEligibleState: (stripType) => coordination.tofiEligibleState(stripType),
  validateCarrierHandoff: () => ({ ok: true }),
  voidMarsaForAssignment: () => null,
};

export function fullRules(overrides = {}) {
  return { ...DEFAULT_RULES, ...overrides };
}
export { REQUIRED_RULES };
