'use strict';

// Per-acting-Position permission evaluation (EFSPImplementationGuide.md
// §4.8.4): evaluated for the SINGLE acting Position on a Mutation, NEVER as a
// union of every Position a controller is signed on to (defect D21): "Permissions
// MUST be evaluated per acting Position, never as the union of the signed-on set."
// canMutate()'s signature is the guard by construction: it takes exactly one
// actingPositionId, with nowhere for a set to sneak in.
//
// The coordination primitives exist (guide §4.6): their table is
// authority/primitives.js and their mechanics board/coordination.js and
// board/tofi.js. HANDOFF, POINT_OUT and TOFI are ops like any other.
//
// The tables live in the authority registry (docs/adr/0095; authority/): the
// op-kind vocabulary (the coordination kinds included) in op-kinds.js, the class rules in classes.js, each Position
// family's grants and capability columns in positions/<family>.js (the MRU
// capability table is docs/adr/0080), each strip type's state owners in
// strip-types/<type>.js, all composed in authority/index.js. This module is
// their facade, plus the one-Position predicates (the D21 gates).
//
// The tables are keyed by ROLE and name roles (docs/wip/DES-ROLES.md §4.2). Every predicate takes Position ids and is
// built by createPermission({ classOf, directory }): it looks the one acting Position's role up (directory.roleOf) and
// reads the role's row; a Position no Facility has has no role and is refused everything. There are no module-level
// predicates, so nothing can pass a Position id where a role goes.
//
// Ownership (does the acting Position own THIS Strip?) is enforced separately
// and unconditionally by the Board (board/strip-ops.js's NOT_OWNER gate). This
// module answers a different question: is this Position CLASS allowed to
// perform this kind of Mutation at all, regardless of ownership?
//
// CreateStrip is a SECOND, strip-type-scoped permission axis
// (canCreateStripType): a flat table in which every Position can do everything
// would prove nothing about per-acting-Position evaluation.

const authority = require('./authority');
const { ROLES } = require('./authority/roles');
const { OP_KINDS, COORDINATION_OP_KINDS, AP_CTR_ONLY_OP_KINDS, TOFI_OP_KINDS, AIRSPACE_ENTRY_OP_KINDS, FORMATION_OP_KINDS, PATTERN_OP_KINDS, VFR_OP_KINDS } = require('./authority/op-kinds');
const { NO_STRIP_OP_CLASSES, _worksNoStrips, _hasNoScope } = require('./authority/classes');
const { TACTICAL_CAPABILITIES, READ_SCOPES, TOFI_ANSWER_ACTIONS, tacticalRowOf } = require('./authority/positions/tactical');
const { CARRIER_CAPABILITIES, carrierCapOf } = require('./authority/positions/carrier');
const { INCIRLIK_CAPABILITIES, incirlikCapOf } = require('./authority/positions/incirlik-military');
const { CARRIER_HANDOFFS } = require('./carrier/handoffs'); // pure (docs/adr/0064)
const { DEPARTURE_STATE_OWNERS } = require('./authority/strip-types/departure');
const { ARRIVAL_STATE_OWNERS } = require('./authority/strip-types/arrival');
const { OVERFLIGHT_STATE_OWNERS } = require('./authority/strip-types/overflight');
const { MISSION_STATE_OWNERS } = require('./authority/strip-types/mission');
const { LAUNCH_STATE_OWNERS } = require('./authority/strip-types/cv-launch');
const { RECOVERY_STATE_OWNERS } = require('./authority/strip-types/cv-recovery');
const { FINAL_STATE_OWNERS } = require('./authority/strip-types/final');
const {
  CREATE_STRIP_TYPE_PERMISSIONS, STATE_OWNERS_BY_STRIP_TYPE, RUNWAY_STATUS_OP_OWNERS, NON_OWNER_BLOCK_WRITES, TOFI_COUNTERPARTS,
} = authority;

const _own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

/**
 * The directory createPermission reads, from a facility config (facility-config.js's roleOf, facilityOf,
 * positionsWithRole, receiverFor, getFacilityIds), each read at call time so a reloaded config is seen.
 */
function directoryOf(facilityConfig) {
  return {
    roleOf: (positionId) => facilityConfig.roleOf(positionId),
    facilityOf: (positionId) => facilityConfig.facilityOf(positionId),
    positionsWithRole: (facilityId, role) => facilityConfig.positionsWithRole(facilityId, role),
    receiverFor: (facilityId, fromPositionId, role) => facilityConfig.receiverFor(facilityId, fromPositionId, role),
    facilityIds: () => facilityConfig.getFacilityIds(),
  };
}

/**
 * Every predicate, for Position ids. The classes (facility-config's `positionClasses`) decide which ops a Position may do
 * at all (D12) and whether it may correlate or declare MARSA; the roles (`positionRoles`, through `directory`) pick the
 * row of every table. Built by the composition root from the facility config it built, so nothing here reads
 * configuration when this file is required (docs/adr/0095 §4).
 * @param {{classOf:(positionId:string)=>string|null, directory:{roleOf:Function, facilityOf:Function,
 *   positionsWithRole:Function, receiverFor:Function, facilityIds:Function}}} deps  classOf: facility-config's getPositionClass; directory:
 *   directoryOf(facilityConfig)
 */
function createPermission({ classOf, directory } = {}) {
  if (typeof classOf !== 'function') throw new Error('createPermission needs classOf (facility-config getPositionClass)');
  for (const k of ['roleOf', 'facilityOf', 'positionsWithRole', 'receiverFor', 'facilityIds']) {
    if (!directory || typeof directory[k] !== 'function') throw new Error(`createPermission needs directory.${k} (permission.js directoryOf(facilityConfig))`);
  }
  const roleOf = (positionId) => (typeof positionId === 'string' ? directory.roleOf(positionId) : null);
  const worksNoStrips = (positionId) => _worksNoStrips(classOf, positionId);
  const hasNoScope = (positionId) => _hasNoScope(classOf, positionId);
  /** Every Position of `positionId`'s own Facility holding one of `roles`, in role order then file order. */
  const inOwnFacility = (positionId, roles) => {
    const facilityId = typeof positionId === 'string' ? directory.facilityOf(positionId) : null;
    return facilityId ? roles.flatMap(r => directory.positionsWithRole(facilityId, r)) : [];
  };

  /**
   * @param {string} actingPositionId — exactly one Position; never a set
   * @param {string} opKind
   * @returns {boolean}
   */
  function canMutate(actingPositionId, opKind) {
    if (worksNoStrips(actingPositionId)) return false;
    const role = roleOf(actingPositionId);
    const allowed = _own(authority.PERMISSIONS, role) ? authority.PERMISSIONS[role] : null;
    return !!allowed && allowed.has(opKind) && !authority.strippedByClass(opKind, actingPositionId, classOf);
  }

  /**
   * canMutate for one ACTION of an op kind (docs/adr/0101): a role whose grant of a coordination kind is narrower
   * than the kind (CV_MARSHAL answers a HANDOFF, never proposes) lists its actions in the registry's COORDINATION_ACTIONS.
   */
  function canMutateAction(actingPositionId, opKind, action) {
    if (!canMutate(actingPositionId, opKind)) return false;
    const role = roleOf(actingPositionId);
    const rows = _own(authority.COORDINATION_ACTIONS, role) ? authority.COORDINATION_ACTIONS[role] : null;
    if (!rows || !Object.prototype.hasOwnProperty.call(rows, opKind)) return true;
    return rows[opKind].includes(action);
  }

  /**
   * May this Position bind or unbind a surveillance contact to a flight
   * (WP5, docs/adr/0045)?
   *
   * Refused by CLASS, on the same basis as canMutate's first line: guide §4.1
   * rule 2 makes a range Position the using agency, which "works no Strips" and
   * has no flights to identify. Under docs/adr/0042 it has no scope either, so
   * there is nothing for it to have seen.
   *
   * Everything else may. A correlation is not a clearance and no Position owns
   * a flight data — a controller who can see the contact must be able to say so, even
   * about a flight whose Strip belongs to somebody else. That includes an MRU:
   * D12 is about being asked to provide ATC SERVICE (handoffs, point-outs), and
   * "which blip is this" is not that. A Position no Facility has may not.
   */
  function canCorrelate(actingPositionId) {
    return roleOf(actingPositionId) !== null && !worksNoStrips(actingPositionId) && !hasNoScope(actingPositionId);
  }

  /**
   * May this Position declare, amend, end or void a MARSA relation (WP6,
   * docs/adr/0051)?
   *
   * Refused by CLASS, the same first line canMutate and canCorrelate share: guide
   * §4.1 rule 2 makes a range Position the using agency, which "works no Strips"
   * and therefore has no flights to put into a relation.
   *
   * Everything else may, INCLUDING an MRU (TAC_C2/GCI). That is deliberate and it
   * is not D12: D12 is about an MRU being asked to provide ATC SERVICE —
   * handoffs, point-outs, separation — and MARSA is the precise opposite. It is
   * the military authority saying it will separate its own aircraft, which is the
   * MRU's own assertion to make. §9.2 rule 1 puts the declaration with the tanker
   * and makes it verbal; whichever Position takes that call records it.
   *
   * Kept as its own predicate rather than an entry in OP_KINDS for the reason the
   * module comment gives about the flat table: every PERMISSIONS entry built with
   * a `.filter()` would pick a new op kind up silently, which is the
   * maximally-permissive trap D21 exists to catch.
   */
  function canDeclareMarsa(actingPositionId) {
    return roleOf(actingPositionId) !== null && !worksNoStrips(actingPositionId) && !hasNoScope(actingPositionId);
  }

  /**
   * The role-scoped half of CreateStrip permission (see the module comment).
   * Structurally the same D21 guard as canMutate() — exactly one
   * actingPositionId, never a signed-on set.
   * @param {string} actingPositionId
   * @param {string} stripType — the strip type being created (e.g. 'DEPARTURE')
   * @returns {boolean}
   */
  function canCreateStripType(actingPositionId, stripType) {
    const role = roleOf(actingPositionId);
    const allowed = _own(CREATE_STRIP_TYPE_PERMISSIONS, role) ? CREATE_STRIP_TYPE_PERMISSIONS[role] : null;
    return !!allowed && allowed.has(stripType);
  }

  /**
   * @param {string} actingPositionId
   * @param {string} stripType
   * @param {string} state — the Strip's CURRENT state (the one being advanced FROM)
   * @returns {boolean}
   */
  function canActOnState(actingPositionId, stripType, state) {
    const role = roleOf(actingPositionId);
    if (role === null) return false;
    // docs/adr/0146: a VFR strip has no per-state owners; whoever holds it works it (the Board's owner gate decides who).
    const family = authority.stripTypeFamily(stripType);
    if (family && family.ownerWorksEveryState) return state !== 'DROPPED' && family.states.includes(state);
    return authority.stateOwners(stripType, state).includes(role);
  }

  /**
   * Exactly two parameters: ONE acting Position, never a signed-on set — D21 by
   * construction. A controller signed on to LC and AP acts as one or the other, and
   * an acknowledgement sent as LC never counts as AP's.
   */
  function canActOnRunwayStatus(actingPositionId, opKind) {
    const owners = _own(RUNWAY_STATUS_OP_OWNERS, opKind) ? RUNWAY_STATUS_OP_OWNERS[opKind] : null;
    const role = roleOf(actingPositionId);
    return !!owners && role !== null && owners.includes(role);
  }

  /**
   * The Positions that answer TOFI on a line `ownerPositionId` is working: the receivers of the owner role's
   * `tofiAnsweredBy` role (TAC_C2 for an AIC-held line) in the owner's Facility (receiverFor, docs/adr/0172 §3): the one
   * Position with the role, or the file's `receivers` entry (a list: any of them answers). [] when the role has none, or
   * the Facility has no answerer.
   * @returns {string[]}
   */
  function tofiAnswerersFor(ownerPositionId) {
    const row = tacticalRowOf(roleOf(ownerPositionId));
    const facilityId = typeof ownerPositionId === 'string' ? directory.facilityOf(ownerPositionId) : null;
    if (!row || !row.tofiAnsweredBy || !facilityId) return [];
    const r = directory.receiverFor(facilityId, ownerPositionId, row.tofiAnsweredBy);
    if (!r) return [];
    return r.positionId ? [r.positionId] : [...(r.choices || r.alternate)];
  }

  /**
   * The only Positions a line `ownerPositionId` owns may be transferred to: every Position of its Facility with one of
   * its role's `handBackTo` roles (a validation set). Null when the role is unrestricted, or the Position unknown.
   * @returns {string[]|null}
   */
  function handBackTargetsFor(ownerPositionId) {
    const row = tacticalRowOf(roleOf(ownerPositionId));
    return row && row.handBackTo ? inOwnFacility(ownerPositionId, row.handBackTo) : null;
  }

  /** @returns {'ALL'|'OWNED'} what a session holding only such a Position is sent (a role with no row: ALL). */
  function readScopeFor(positionId) {
    const row = tacticalRowOf(roleOf(positionId));
    return (row && row.readScope) || 'ALL';
  }

  /**
   * The valid TOFI counterparts of `actingPositionId`: every Position, in ANOTHER Facility, holding one of its role's
   * counterpart roles, in role order then Facility order. [] when it has none.
   * Scaffolding: DES-ROLES slice 4's `tofiPartners` (facility-file topology) replaces this role search.
   * @returns {{facilityId:string, positionId:string}[]}
   */
  function tofiCounterparts(actingPositionId) {
    const role = roleOf(actingPositionId);
    const roles = _own(TOFI_COUNTERPARTS, role) ? TOFI_COUNTERPARTS[role] : [];
    const own = directory.facilityOf(actingPositionId);
    const out = [];
    for (const r of roles) {
      for (const facilityId of directory.facilityIds()) {
        if (facilityId === own) continue;
        for (const positionId of directory.positionsWithRole(facilityId, r)) out.push({ facilityId, positionId });
      }
    }
    return out;
  }

  /**
   * The few ops a Position may perform on a Strip it does NOT own (docs/adr/0080).
   * Ownership stays the rule (guide §4.4 rule 2); each row below is one narrow,
   * named exception, and nothing else crosses it (T1: a general "TAC_C2 may act
   * on AIC's lines" would undo H2).
   *
   *  - TOFI answer (B2): on a MISSION Strip, a Position of the role `tofiAnsweredBy` names
   *    for its owner (TAC_C2 for an AIC-held line; AIC "works under TAC_C2's
   *    TOFI", guide §4.1, ADR 0025) may ACCEPT, REJECT or TRANSFER_COMMS.
   *  - Back to stack (docs/adr/0156): the Marshal's CarrierHandoff RETURN_TO_STACK on a CV_RECOVERY Strip a lane holds
   *    (FINAL_APPROACH, DIRTY).
   *  - OPS alert status (S-L13, H56): OPS owns Block 14E on a DEPARTURE at every
   *    state until it is DROPPED, whoever holds the Strip. Likewise 3G ORDNANCE (UI-A U1).
   * The acting Position must still hold the op kind (canMutate runs first).
   */
  function mayActBesideOwner(actingPositionId, strip, op) {
    if (!strip || !op) return false;
    const role = roleOf(actingPositionId);
    if (role === null) return false;
    // The Marshal acts beside the owner only on his own ship's Strips: the acting and owning Positions in one Facility.
    const sameFacility = () => typeof strip.ownerPositionId === 'string'
      && directory.facilityOf(actingPositionId) === directory.facilityOf(strip.ownerPositionId);
    if (op.kind === 'TOFI' && strip.stripType === 'MISSION' && TOFI_ANSWER_ACTIONS.includes(op.action)) {
      return tofiAnswerersFor(strip.ownerPositionId).includes(actingPositionId);
    }
    // docs/adr/0156: Back to stack. The Marshal sends a flight on the approach (the lane's Strip) back into its stack.
    if (op.kind === 'CarrierHandoff' && op.transfer === 'RETURN_TO_STACK') {
      return role === ROLES.CV_MARSHAL && sameFacility() && strip.stripType === 'CV_RECOVERY' && ['FINAL_APPROACH', 'DIRTY'].includes(strip.state);
    }
    // docs/adr/0156, 0157: Abort to the Case II/III stack, on a Case I flight PriFly already holds, cleared to land.
    if (op.kind === 'CarrierHandoff' && op.transfer === 'ABORT_TO_STACK') {
      return role === ROLES.CV_MARSHAL && sameFacility() && strip.stripType === 'CV_RECOVERY' && strip.state === 'SIGNAL_CHARLIE';
    }
    // docs/adr/0146 (H175 VR-Q2): the receiver of a VFR handoff accepts it (the STARS accept): the one Position it names.
    if (op.kind === 'VfrHandoff' && op.action === 'ACCEPT') {
      return strip.stripType === 'VFR' && !!strip.vfrHandoff && strip.vfrHandoff.toPositionId === actingPositionId;
    }
    if (op.kind === 'SetBlock' && strip.state !== 'DROPPED') {
      return NON_OWNER_BLOCK_WRITES.some(r => r.blockId === op.blockId && r.stripType === strip.stripType && r.positions.includes(role));
    }
    return false;
  }

  // The carrier's ship-level capabilities (authority/positions/carrier.js), one acting Position each (D21).
  function canEditCarrierState(actingPositionId) { return carrierCapOf(roleOf(actingPositionId), 'editsCarrierState'); }
  function canSequenceMarshalStack(actingPositionId) { return carrierCapOf(roleOf(actingPositionId), 'sequencesStack'); }
  /** May this Position record this carrier transfer (the row's `from` roles, carrier/handoffs.js)? */
  function canRecordCarrierHandoff(actingPositionId, kind) {
    const row = _own(CARRIER_HANDOFFS, kind) ? CARRIER_HANDOFFS[kind] : null;
    const role = roleOf(actingPositionId);
    return !!row && role !== null && row.from.includes(role);
  }

  // The final controller's columns (authority/positions/incirlik-military.js), one acting Position each (D21).
  /** May this Position hand an arrival to the final controller? */
  function canHandOffToFinal(actingPositionId) { return incirlikCapOf(roleOf(actingPositionId), 'handsOffToFinal'); }
  /** May this Position record the final controller's calls on a FINAL Strip? */
  function canRecordFinalCall(actingPositionId) { return incirlikCapOf(roleOf(actingPositionId), 'recordsFinalCalls'); }

  /** @returns {Set<string>} the op kinds this Position holds (its role's grant, its class's D12 strip-back applied). */
  function opsOf(positionId) { return worksNoStrips(positionId) ? new Set() : authority.opsFor(roleOf(positionId), positionId, classOf); }

  /**
   * Everything the registry knows this Position may do, for reading (never for a gate: the predicates above are the
   * gates, D21). Null for a Position whose role no family registered.
   * @returns {{family:string, ops:Set<string>, createsStripTypes:Set<string>|null, capabilities:object}|null}
   */
  function capabilitiesFor(positionId) {
    const caps = authority.capabilitiesForRole(roleOf(positionId));
    return caps ? { ...caps, ops: opsOf(positionId) } : null;
  }

  /** @returns {{create:string|null, edit:string|null, delete:string|null, use:boolean}} the Position's airspace row. */
  function airspaceRowFor(positionId) { return authority.airspaceRowFor(roleOf(positionId), positionId, classOf); }

  return {
    canMutate, canMutateAction, canCorrelate, canDeclareMarsa, canCreateStripType, canActOnState, canActOnRunwayStatus,
    mayActBesideOwner, tofiCounterparts, handBackTargetsFor, tofiAnswerersFor, readScopeFor,
    canEditCarrierState, canSequenceMarshalStack, canRecordCarrierHandoff, canHandOffToFinal, canRecordFinalCall,
    capabilitiesFor, airspaceRowFor, opsOf,
  };
}

module.exports = {
  createPermission, directoryOf,
  CREATE_STRIP_TYPE_PERMISSIONS, STATE_OWNERS_BY_STRIP_TYPE,
  DEPARTURE_STATE_OWNERS, ARRIVAL_STATE_OWNERS, OVERFLIGHT_STATE_OWNERS, MISSION_STATE_OWNERS,
  OP_KINDS, COORDINATION_OP_KINDS, AP_CTR_ONLY_OP_KINDS, TOFI_OP_KINDS, AIRSPACE_ENTRY_OP_KINDS, FORMATION_OP_KINDS, PATTERN_OP_KINDS, VFR_OP_KINDS, TOFI_COUNTERPARTS,
  NO_STRIP_OP_CLASSES,
  RUNWAY_STATUS_OP_OWNERS,
  TACTICAL_CAPABILITIES, READ_SCOPES, NON_OWNER_BLOCK_WRITES,
  CARRIER_CAPABILITIES,
  LAUNCH_STATE_OWNERS, RECOVERY_STATE_OWNERS, FINAL_STATE_OWNERS,
  INCIRLIK_CAPABILITIES,
};
