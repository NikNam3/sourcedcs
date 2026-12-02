'use strict';

// The CARRIER Position family (authority registry, S3-2): CV_MARSHAL, CV_PRIFLY,
// the approach lanes CV_APP (docs/adr/0064 B4, docs/adr/0074) and CV_DEP (docs/adr/0155). Moved from permission.js.
// Every table here is keyed by role and names roles (docs/wip/DES-ROLES.md §4.2): the two approach lanes share the
// one role CV_APP, so they share one row.

const { ROLES } = require('../roles');
const { NON_CREATE_OPS } = require('../op-kinds');

const PERMISSIONS = {
  // The CARRIER Facility (docs/adr/0064 B4, docs/adr/0074; guide §4.1: "Military
  // ATC afloat"). Written as literals over NON_CREATE_OPS, which already excludes
  // every coordination primitive, TOFI, ConvertToArrival and the airspace-entry
  // ops: "the carrier does not talk to the centre" (§9.13) holds by construction,
  // not by a list that has to stay current. The Marshal originates the recovery
  // check-in and PriFly the launch (docs/adr/0155); FINAL and PATTERN Strips come only by a
  // carrier transfer. CarrierHandoff is NOT in OP_KINDS (it is not a `.filter()`
  // grant anyone could pick up silently): board/ops/carrier-handoff.js asks
  // permission.js's canRecordCarrierHandoff, one acting Position and one transfer kind.
  // docs/adr/0101 (DR-3): the Marshal RECEIVES a HANDOFF (and asks for a ControlRelease); it proposes nothing, which
  // COORDINATION_ACTIONS below holds at the action level, since the grant is by op kind.
  [ROLES.CV_MARSHAL]: new Set([...NON_CREATE_OPS, 'CreateStrip', 'HANDOFF', 'ControlRelease']),
  [ROLES.CV_PRIFLY]:  new Set([...NON_CREATE_OPS, 'CreateStrip']),
  [ROLES.CV_APP]:     new Set(NON_CREATE_OPS),
  [ROLES.CV_DEP]:     new Set(NON_CREATE_OPS),
};

/**
 * The actions of a coordination op kind a Position may use, where its grant is narrower than the kind (docs/adr/0101).
 * A Position absent here has every action of every kind it holds. CV_MARSHAL answers a HANDOFF and marks it checked
 * in (docs/adr/0122); it never PROPOSEs or CANCELs ("the carrier does not talk to the centre" stays true outbound).
 */
const COORDINATION_ACTIONS = {
  [ROLES.CV_MARSHAL]: {
    HANDOFF: ['ACCEPT', 'REJECT', 'CHECKED_IN'],
    ControlRelease: ['REQUEST'],
  },
};

/**
 * What a coordination replica is minted as at a Position whose strip type differs from the sender's (docs/adr/0101 DR-3):
 * { receivingRole: { senderStripType: { senderState: { stripType, state } } } }. An ARRIVAL at INBOUND handed to
 * the Marshal is a MARSHAL Strip at IN_STACK, and ACCEPT joins it to the stack through the check-in path.
 */
const REPLICA_ON_RECEIPT = {
  [ROLES.CV_MARSHAL]: { ARRIVAL: { INBOUND: { stripType: 'CV_RECOVERY', state: 'STACK' } } },
};

const CREATE_STRIP_TYPE_PERMISSIONS = {
  // Launch and recovery check-in are both a MARSHAL Strip (ADR 0064: a launch is
  // a MARSHAL Strip in LAUNCH). FINAL and PATTERN are never created, only
  // converted to by a carrier transfer, so no Position may CreateStrip them.
  // docs/adr/0155: PriFly creates the launch, the Marshal the recovery. Which one is the state's owner
  // (MARSHAL's `creatorOwnsInitialState`): PriFly owns LAUNCH, the Marshal IN_STACK.
  [ROLES.CV_MARSHAL]: new Set(['CV_RECOVERY']),
  [ROLES.CV_PRIFLY]:  new Set(['CV_LAUNCH']),
};

/**
 * The carrier's ship-level capabilities (docs/adr/0064 B4, docs/adr/0074), in
 * the capability-table shape docs/adr/0080 gave the tactical Positions: one row
 * per role, one column per capability, static (P5), so the next capability
 * is a column. Read through permission.js's one-Position predicates (D21: exactly one
 * acting Position, never a signed-on set). They are predicates and not OP_KINDS
 * entries because the Case, the stack and the ship input are not Strip ops: they
 * go to the CarrierStore (carrier-store.js), which asks these.
 *
 *  editsCarrierState  the carrier management panel's values (docs/adr/0113, decisions H119): the Case, BRC, final bearing,
 *                     ramp time, marshal radial and first fix, weather at the ship, the recovery tanker. PriFly and the
 *                     Marshal; the approach lanes read. (The Case was PriFly's alone before; H119 gives both the panel.)
 *  sequencesStack     every stack op: who lands in which slot
 *
 * A carrier transfer's sender is read from CARRIER_HANDOFFS[kind].from (the
 * model's own data), not repeated here.
 */
const CARRIER_CAPABILITIES = {
  [ROLES.CV_MARSHAL]: { editsCarrierState: true,  sequencesStack: true },
  [ROLES.CV_PRIFLY]:  { editsCarrierState: true,  sequencesStack: false },
  [ROLES.CV_APP]:     { editsCarrierState: false, sequencesStack: false },
  [ROLES.CV_DEP]:     { editsCarrierState: false, sequencesStack: false },
};

/** Does `role` hold the boolean column `key` of CARRIER_CAPABILITIES? */
function carrierCapOf(role, key) {
  return typeof role === 'string' && Object.prototype.hasOwnProperty.call(CARRIER_CAPABILITIES, role) && CARRIER_CAPABILITIES[role][key] === true;
}

const family = {
  family: 'carrier',
  roles: [ROLES.CV_MARSHAL, ROLES.CV_PRIFLY, ROLES.CV_APP, ROLES.CV_DEP],
  permissions: PERMISSIONS,
  createsStripTypes: CREATE_STRIP_TYPE_PERMISSIONS,
  capabilities: CARRIER_CAPABILITIES,
  coordinationActions: COORDINATION_ACTIONS,
  replicaOnReceipt: REPLICA_ON_RECEIPT,
};

module.exports = {
  family, CARRIER_CAPABILITIES, carrierCapOf,
};
