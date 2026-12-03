'use strict';

// The `rules` one Facility's Board is built with (board-store.js, required-rules.js): what the Board asks of everything
// outside it. Most entries forward to a module (`permission`, `blockMap`, `nla`, the Facility's config view) with this
// Facility's id filled in; the rest are closures over the shared stores (one per process) and over `facilities`, which is
// filled in as the Facilities are built, so a cross-Facility lookup reads it at call time, never at build time.
// Moved out of createEfsp (index.js) so that function keeps only the order things are built in (ARCH-S #9).

const carrierModel = require('./carrier');
const sfaModel = require('./sfa');
const parFinal = require('./par-final');
const authority = require('./authority');
const nla = require('./nla');
const blockMap = require('./block-map');
const coordination = require('./coordination');
const { createDivertDestinations } = require('./divert-destination');
const { canReceive } = require('./receipt-bay');

/**
 * @param {object} deps
 * @param {string} deps.facilityId
 * @param {object} deps.facilityConfig
 * @param {object} deps.permissionRules `permission.createPermission({ classOf, directory })`: every predicate, for Position ids
 * @param {object} deps.positionStore this Facility's PositionStore
 * @param {Map<string, {boardStore:object}>} deps.facilities every Facility's Board, filled in as they are built
 * @param {{airspaceStore:object, marsaStore:object, runwayStatusStore:object, carrierStore:object}} deps.stores the shared stores
 * @param {(flightDataId:string, forFacilityId:string) => object} deps.regimeLocator the TOFI regime locator (regime-locator.js)
 * @param {{namesToIcao:(theater:string|null)=>Record<string,string>}} deps.airfields the airfield index (src/airfields.js)
 */
/**
 * The `handoffTargets` rule over a facility config: where the acting Position may hand a Strip of `stripType`
 * ({facilityId, positionId}[]), the topology's targets in the strip type's direction that can hold the replica
 * (receipt-bay.js). Exported so the unit tests' full-rules.mjs uses this very rule.
 */
function handoffTargetsOf(facilityConfig) {
  return (actingPositionId, stripType) => {
    const direction = authority.handoffDirectionOf(stripType);
    if (!direction) return [];
    return facilityConfig.topology.handoffTargetsFor(actingPositionId, direction).filter(t => canReceive({
      bays: facilityConfig.getBaysFor(t.positionId, t.facilityId), role: facilityConfig.roleOf(t.positionId), stripType,
    }));
  };
}

function buildFacilityRules({ facilityId, facilityConfig, permissionRules, positionStore, facilities, stores, regimeLocator, airfields, release = null }) {
  const { airspaceStore, marsaStore, runwayStatusStore, carrierStore, correlationStore = null } = stores;
  // This Facility's carrier hull, or null: a carrier Facility is one a hull is bound to (DES-ROLES §4.3a). Every carrier
  // rule below answers for that one hull; a Facility with none has no Case, no stack and no lane.
  const hullId = carrierStore ? carrierStore.hullOfFacility(facilityId) : null;
  // docs/adr/0111 §3: a field we run is one a Facility config names, or a carrier hull.
  const divertDestinationFor = createDivertDestinations({
    airportIcaos: () => facilityConfig.getFacilityIds().map(id => (facilityConfig.getFacilityConfig(id).runwayStatus || {}).airportIcao).filter(Boolean),
    hullIds: () => carrierStore.hullIds(),
    // A typed field name, in the loaded mission's theater (the airspace store's, docs/adr/0098 §2).
    icaoByName: () => airfields.namesToIcao(airspaceStore.currentTheater()),
  });
  /** The airspace an entry op names: the op's for an approval, the Strip's current entry for a clear. */
  function _entryAirspaceOf(strip, op) {
    if (op.kind === 'ApproveAirspaceEntry') return op.airspaceId || null;
    if (op.kind === 'ClearAirspaceEntry') return (strip.airspaceEntry && strip.airspaceEntry.airspaceId) || null;
    return null;
  }
  function _usingAgencyEntry(actingPositionId, strip, op) {
    if (!strip || !op || strip.state === 'DROPPED') return false;
    const airspaceId = _entryAirspaceOf(strip, op);
    return !!airspaceId && airspaceStore.isUsingAgency(airspaceId, actingPositionId);
  }
  return {
    divertDestinationFor,
    resolveBlockTarget:  (blockId, stripType) => blockMap.resolveBlockTarget(stripType, blockId, facilityId),
    isBlockVisible:      (stripType, blockId) => facilityConfig.isBlockVisible(stripType, blockId, facilityId),
    bayImpliesState:     (bayId) => facilityConfig.bayImpliesState(bayId, facilityId),
    bayHoldsStripType:        (bayId) => facilityConfig.bayHoldsStripType(bayId, facilityId),
    bayExists:           (bayId) => facilityConfig.bayExists(bayId, facilityId),
    bayForImpliedState:  (positionId, state) => facilityConfig.bayForImpliedState(positionId, state, facilityId),
    coordinationBayFor:  (positionId) => facilityConfig.coordinationBayFor(positionId, facilityId),
    computeNla:          (strip, flightData, now, ctx) => nla.computeNla(strip, flightData, now, ctx),
    isValidState:        (state, stripType) => nla.isValidState(state, stripType),
    isValidStripType:         (stripType) => blockMap.isValidStripType(stripType),
    isStaffed:          (positionId) => positionStore.isStaffed(positionId),
    // docs/wip/DES-ROLES.md §4.2: the rules name roles. A Position's role; the Position a rule hands to is receiverFor's.
    roleOf:              (positionId) => facilityConfig.roleOf(positionId),
    // docs/adr/0172 §3: the Position a transfer from `from` to `role` lands on in THIS Facility ({ positionId } | { choices }
    // | { alternate } | null), from the facility file's `receivers` or the one Position of the role; never another Facility's.
    receiverFor:         (from, role) => facilityConfig.receiverFor(facilityId, from, role),
    // DES-ROLES §4.2a: where the acting Position may hand a Strip of `stripType` ({facilityId, positionId}[]), from the
    // topology keys in the direction the strip type's family names; [] for a strip type that is not coordinated. A target
    // that could not hold the replica (receipt-bay.js, the accept's own placement rule) is left out (ROLES-PLAN-S4 S7).
    handoffTargets: handoffTargetsOf(facilityConfig),
    consolidatedAt: (positionId) => positionStore.consolidatedAt(positionId),
    handBackTo: (positionId) => positionStore.handBackTo(positionId),
    canMutate:           (actingPositionId, opKind) => permissionRules.canMutate(actingPositionId, opKind),
    canMutateAction:     (actingPositionId, opKind, action) => permissionRules.canMutateAction(actingPositionId, opKind, action),
    // docs/adr/0101 — which control axis (TURNS, ALTITUDE) a Block write is, from the Block Map's own tags.
    controlAxisFor:      (stripType, blockId) => blockMap.controlAxisFor(stripType, blockId),
    canCreateStripType:  (actingPositionId, stripType) => permissionRules.canCreateStripType(actingPositionId, stripType),
    canActOnState:       (actingPositionId, stripType, state) => permissionRules.canActOnState(actingPositionId, stripType, state),
    isSelfCoordinated:   (controllerId, positionId) => positionStore.isSelfCoordinated(controllerId, positionId),
    // docs/adr/0080 — the tactical capability table and the Bay lookups the
    // ownership, hand-back and consolidation rules read.
    baysFor:             (positionId) => facilityConfig.getBaysFor(positionId, facilityId),
    handBackTargetsFor:  (positionId) => permissionRules.handBackTargetsFor(positionId),
    // docs/adr/0119 (H136 VQ5 a, 14 CFR 73.15 (c)(2), JO 7110.65BB para 9-3-1 a-b): beside permission.js's table, the using
    // agency of an airspace approves (or clears) a flight's entry into it on a Strip of its own Facility it does not hold.
    mayActBesideOwner:   (actingPositionId, strip, op) => permissionRules.mayActBesideOwner(actingPositionId, strip, op)
      || _usingAgencyEntry(actingPositionId, strip, op),
    // `airspaceId` null: the using agency of any airspace (ClearAirspaceEntry's authorize, before the Strip is read).
    isAirspaceUsingAgency: (positionId, airspaceId) => airspaceStore.isUsingAgency(airspaceId == null ? null : airspaceId, positionId),
    // WP4A (docs/adr/0015) — this Facility's own id, and a lazy accessor
    // to the OTHER Facility's BoardStore instance for cross-Facility
    // coordination. Lazy (a closure over `facilities`, resolved at call
    // time, not at construction time) because both Facilities'
    // BoardStore instances don't exist yet on the first iteration of
    // this loop — see the wiring loop below.
    facilityId,
    // WP4A gap-closure (docs/adr/0022) — is a written directive on file
    // for AIT at this Facility? Guide §4.6 rule 7: "configuration, not a
    // default." Plain config value.
    aitAuthorized: !!facilityConfig.getFacilityConfig(facilityId).aitAuthorized,
    peerBoard: (otherFacilityId) => {
      const other = facilities.get(otherFacilityId);
      return other ? other.boardStore : null;
    },
    // Every Facility's id, for a rule that reads every Board (a launch meeting its ATO line, carrier/ato-bind.js).
    facilityIds: () => facilityConfig.getFacilityIds(),
    // How many live (non-DROPPED) Strips still reference this flight data, across
    // EVERY Facility, excluding one Strip by id. Deliberately global rather
    // than this Facility's own Board: the FlightDataStore and its CodeAllocator
    // are shared across all Facilities (see this file's module comment),
    // so "is anyone still using this beacon code" is only answerable by
    // looking at all of them. Same lazy-closure-over-`facilities` shape as
    // peerBoard above, for the same construction-order reason.
    liveStripsForFlightData: (flightDataId, excludeStripId) => {
      let n = 0;
      for (const { boardStore } of facilities.values()) {
        for (const s of boardStore.getAll()) {
          if (s.flightDataId === flightDataId && s.stripId !== excludeStripId && s.state !== 'DROPPED') n++;
        }
      }
      return n;
    },
    formationEligibility: (stripType) => authority.formationEligibility(stripType),
    coordinationEffect: (primitive) => coordination.coordinationEffect(primitive),
    // WP4A gap-closure (docs/adr/0022) — which EfspState a strip type
    // must be in to PROPOSE a coordination link (see coordination.js).
    coordinationEligibleState: (stripType) => coordination.coordinationEligibleState(stripType),
    tofiEligibleState: (stripType) => coordination.tofiEligibleState(stripType),
    // WP4A second slice — TOFI's target resolution (permission.js).
    tofiCounterparts: (actingPositionId) => permissionRules.tofiCounterparts(actingPositionId),
    // The RANGE slice — the airspace an entry approval names, so the Strip
    // op can default the frequency from it and see whether it is active.
    // The store is shared across every Facility, so this rule is the same
    // function for all of them.
    airspaceFor: (airspaceId) => airspaceStore.getAirspace(airspaceId),
    // WP6 (docs/adr/0051), §9.2 — the three hooks MARSA needs inside a Strip
    // Mutation. All three are plain closures over the one shared store, with
    // no per-Facility scoping, because a relation is not a Facility's
    // property: a tanker worked by CENTER and a receiver worked by INCIRLIK
    // are in one relation, and a clearance issued at either end must void it.
    //
    // marsaInterlockFor is the Block Map lookup rather than a list of Block
    // ids held in the Board — see block-map.js's interlockFor() for why
    // that separation matters (the same Block id means opposite things on
    // different strip types).
    marsaInterlockFor:       (stripType, blockId) => blockMap.interlockFor(stripType, blockId),
    voidMarsaForAssignment:  (flightDataId, ctx) => marsaStore.voidForAssignment(flightDataId, ctx),
    activeMarsaFor:          (flightDataId) => marsaStore.activeFor(flightDataId),
    regimeLocation:          (flightDataId, forFacilityId) => regimeLocator(flightDataId, forFacilityId),
    retireMarsaForFlightData:       (flightDataId, by) => marsaStore.onFlightDataRetired(flightDataId, by),
    // Ending or voiding a relation writes `tofi.separationRegime` back to
    // ATC on every participant. Those flight data writes are real changes no
    // marsa-delta can carry (a relation is not flight data), so the Board drains
    // them onto its own result and efsp-ws.js puts them in the board-delta's
    // `flightDataList.updated` — see marsa-store.js's drainRegimeWrites() (F-111).
    drainMarsaRegimeWrites:  () => marsaStore.drainRegimeWrites(),
    // WP6 (docs/adr/0061), §9.7 rule 1 — this Facility's runway status view
    // (null where there are no runways, which never inhibits). Cached in the
    // store, so every NLA stamp can afford to ask.
    runwayStatusFor:           () => runwayStatusStore.statusView(facilityId),
    // docs/adr/0174: the release a ground DEPARTURE Strip has (release/release-for.js), null for any other Strip.
    releaseFor:                (strip, flightData, now) => (release ? release.releaseFor(facilityId, strip, flightData, now, runwayStatusStore.statusView(facilityId)) : null),
    // docs/adr/0126 — the airfield this Facility's runways belong to (LeavePattern's departure airport), or null.
    fieldAirport:              () => { const rs = facilityConfig.getFacilityConfig(facilityId).runwayStatus; return (rs && rs.airportIcao) || null; },
    // docs/adr/0074 — the carrier hooks the Board reads (board/strip-ops.js). The NLA out of
    // IN_STACK depends on the Case and on the staffed lane the stack feeds.
    carrierHullId:           () => hullId,
    // "Afloat" (DES-ROLES §4.3a): a carrier Facility, whose FINAL has the carrier's own terminal steps (par-final.js).
    isAfloat:                () => hullId !== null,
    carrierCase:             () => (hullId ? carrierStore.caseValue(hullId) : null),
    carrierLaneFor:          (strip) => (hullId ? carrierStore.laneFor(strip.flightDataId, hullId) : null),
    carrierInStack:          (strip) => (hullId ? carrierStore.inStack(strip.flightDataId, hullId) : false),
    carrierCaseOf:           (strip) => (hullId ? carrierStore.caseOf(strip.flightDataId, hullId) : null), // docs/adr/0156
    canRecordCarrierHandoff: (actingPositionId, kind) => permissionRules.canRecordCarrierHandoff(actingPositionId, kind),
    // The rows name roles (docs/wip/DES-ROLES.md §4.2): the sender and the receiver are checked by their role.
    validateCarrierHandoff: (kind, args) => carrierModel.validateCarrierHandoff(kind, { ...args, roleOf: facilityConfig.roleOf, facilityOf: facilityConfig.facilityOf }),
    carrierHandoffs:        carrierModel.CARRIER_HANDOFFS,
    carrierApplyEffect:      (effect, flightDataId, meta) => (hullId ? carrierStore.applyEffect(effect, flightDataId, { ...meta, hullId })
      : { ok: false, reason: 'VALIDATION_ERROR', detail: `${facilityId} is not a carrier Facility` }),
    carrierAppendFlight:     (flightDataId, meta) => (hullId ? carrierStore.appendFlight(flightDataId, { ...meta, hullId })
      : { ok: false, reason: 'VALIDATION_ERROR', detail: `${facilityId} is not a carrier Facility` }),
    carrierRetireFlight:     (flightDataId, by) => carrierStore.onFlightDataRetired(flightDataId, by),
    // docs/adr/0093 — Bay descriptor flags (`capacity`, `view`); docs/adr/0117 — the single frequency approach and the
    // PAR final. All plain reads of the one Facility config or the capability table, so they are the same functions for
    // every Facility (a Facility without an SFA Bay or a final controller answers null).
    bayDescriptor:           (bayId) => facilityConfig.getBay(bayId, facilityId),
    sfaFrequencyFor:         (bayId, rackId) => sfaModel.frequencyForRack(facilityConfig.getBay(bayId, facilityId), facilityConfig.getSingleFrequencyApproach(facilityId), rackId),
    // docs/adr/0171: a pool Rack with no record (or no answer at all) takes no Strip (move-strip.js, transfer-strip.js).
    sfaRackWithoutFrequency: (bayId, rackId) => sfaModel.rackWithoutFrequency(facilityConfig.getBay(bayId, facilityId), facilityConfig.getSingleFrequencyApproach(facilityId), rackId),
    sfaRackFor:              (bayId, mhz) => sfaModel.rackForFrequency(facilityConfig.getBay(bayId, facilityId), facilityConfig.getSingleFrequencyApproach(facilityId), mhz),
    conversionFor:           (strip, targetBayId) => parFinal.conversionFor(strip, facilityConfig.bayImpliesState(targetBayId, facilityId), { afloat: hullId !== null }),
    canHandOffToFinal:       (actingPositionId) => permissionRules.canHandOffToFinal(actingPositionId),
    canRecordFinalCall:      (actingPositionId) => permissionRules.canRecordFinalCall(actingPositionId),
    // H136 (docs/wip/LT-VFR.md) — flight following binds the contact in the same Mutation, and its end ends the binding.
    // The correlation store is shared theater-wide, so these are the same functions for every Facility.
    correlationHolderOfTrack: (trackId) => (correlationStore ? correlationStore.holderOfTrack(trackId) : null),
    bindTrackOnStart:        (flightDataId, trackId, meta) => (correlationStore ? correlationStore.bindOnStart(flightDataId, trackId, meta) : null),
    endTrackBinding:         (flightDataId, meta) => (correlationStore ? correlationStore.endBinding(flightDataId, meta) : null),
  };
}

module.exports = { buildFacilityRules, handoffTargetsOf };
