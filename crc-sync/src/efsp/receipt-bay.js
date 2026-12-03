'use strict';

// Where a cross-Facility coordination replica settles at the receiving Position (docs/adr/0022, 0087, 0101): the one
// rule for both ends of a HANDOFF.
//   - board/coordination.js's accept moves the replica out of the Coordination Bay into `holdingBay` (else, as before,
//     bayForImpliedState's fallback Bay);
//   - facility-rules.js's `handoffTargets` offers and accepts a topology target only if it has a Coordination Bay (the
//     PROPOSE mints the replica there, board/coordination.js, and refuses without one) and `receiptBayFor` finds a Bay
//     there (ROLES-PLAN-S4 Task S7, DES-ROLES §4.2a): CARRIER's arrivalFrom names CV_MARSHAL for CTR, but the Marshal
//     can hold an ARRIVAL at INBOUND (minted as the recovery at STACK) and no OVERFLIGHT;
//   - topology.js's `wireTopology` says per Position which strip types it `receives`, so the client mirrors it.
// The replica is minted as authority's `replicaOnReceipt` says, the function receiveCoordinationProposal mints with.

const { isFiledPlans, isCoordination } = require('./bay-kinds');
const { replicaOnReceipt, handoffDirectionOf, stripTypeNames, COORDINATION_ELIGIBLE_STATES } = require('./authority');

/**
 * The Bay that files a Strip of `stripType` at `state`: the Bay that holds its strip type whatever the state
 * (`holdsStripType`, docs/adr/0087), else a Bay that implies the state; never the filed-plan Bay (bay-kinds.js). Null
 * when the Position has neither.
 * @param {{bayId:string, impliesState?:string, holdsStripType?:string}[]} bays  the Position's Bays
 */
function holdingBay(bays, stripType, state) {
  bays = bays.filter(b => !isFiledPlans(b)); // the filed-plan Bay shows cards: a replica settled there is seen by nobody
  return bays.find(b => b.holdsStripType === stripType) || bays.find(b => b.impliesState === state) || null;
}

/**
 * The Bay a replica of a `stripType` Strip handed at `senderState` would settle in at a Position of role `role` with
 * these Bays, or null when that Position cannot hold it.
 */
function receiptBayFor({ bays, role, stripType, senderState }) {
  const minted = replicaOnReceipt(role, stripType, senderState);
  return holdingBay(bays, minted.stripType, minted.state);
}

/** Has a Position with these Bays the Coordination Bay a proposed replica is minted in (bay-kinds.js)? */
function hasCoordinationBay(bays) { return bays.some(isCoordination); }

/**
 * Could the replica of a `stripType` Strip settle at a Position of role `role` with these Bays once accepted? Only a
 * coordinated strip type (a `handoffDirection`), handed from the one state a coordination is proposed in, whose replica
 * finds a Bay there. Says nothing of the Coordination Bay (canReceive asks both).
 */
function canHoldReplica({ bays, role, stripType }) {
  if (!handoffDirectionOf(stripType)) return false;
  return !!receiptBayFor({ bays, role, stripType, senderState: COORDINATION_ELIGIBLE_STATES[stripType] });
}

/**
 * May a Position of role `role` with these Bays take a HANDOFF of a `stripType` Strip? It needs the Coordination Bay the
 * PROPOSE mints the replica in, and a Bay the replica settles in on ACCEPT (canHoldReplica).
 */
function canReceive({ bays, role, stripType }) {
  return hasCoordinationBay(bays) && canHoldReplica({ bays, role, stripType });
}

/** @returns {string[]} the strip types `canReceive` allows, in the authority's strip-type order (facilityTopology's `receives`) */
function receivedStripTypes({ bays, role }) {
  return stripTypeNames().filter(stripType => canReceive({ bays, role, stripType }));
}

module.exports = { holdingBay, receiptBayFor, hasCoordinationBay, canHoldReplica, canReceive, receivedStripTypes };
