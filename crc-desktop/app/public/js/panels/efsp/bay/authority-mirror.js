'use strict';
import { COORDINATION_ELIGIBLE_STATES } from '../efsp-nla.js';
import { facilityOfPosition, positionsWithRole, roleOf } from '../facility-topology.js';
import { ROLES } from '../roles.js';


// ── WP4A: cross-Facility coordination (guide §4.6, docs/adr/0015-0016) ──
//
// Only HANDOFF/POINT_OUT/TRAFFIC/OPERATIONAL_REQUEST/AIT — the 5 primitives
// crc-sync's authority tables grant exclusively to AP/CTR (§4.6, this slice's civil
// ATC<->ATC scope). No MRU-refusal audit is needed yet: no MRU Position
// exists this slice (docs/adr/0020's deferral) — gating the Coordinate
// button to AP/CTR only is what D12 will extend once one does.
//
// Target Facility/Position is DETERMINISTIC this slice — there are only
// two Facilities, and each of AP/CTR has exactly one counterpart on the
// other side. A real multi-Facility topology would need a picker; this
// slice deliberately doesn't build one it can't yet exercise.
// A target's Facility is looked up when read (the directory is the snapshot's, empty at load: DES-ROLES §4.7).
const at = (positionId) => ({ positionId, get facilityId() { return facilityOfPosition(positionId); } });
export const COORDINATION_TARGETS = {
  AP: at('CTR'),
  CTR: at('AP'),
};

// docs/adr/0101 (DR-3): APP or CTR may also hand an ARRIVAL in its coordination-eligible state to the carrier's Marshal (the Strip never leaves
// the EFSP). The only primitive it takes is a HANDOFF; the server refuses the rest ("CV_MARSHAL does not take ...").
export const CARRIER_HANDOFF_TARGET = at('CV_MARSHAL');
export const CARRIER_HANDOFF_STRIP_TYPE = 'ARRIVAL';

/** Can this Strip be handed to the Marshal? (A key of COORDINATION_TARGETS holding an ARRIVAL in that state.) */
export function canHandOffToCarrier(strip) {
  return !!COORDINATION_TARGETS[strip.ownerPositionId]
    && strip.stripType === CARRIER_HANDOFF_STRIP_TYPE && strip.state === COORDINATION_ELIGIBLE_STATES[CARRIER_HANDOFF_STRIP_TYPE];
}

// ── WP4A second slice: TOFI (guide §4.6.3) — a genuinely different
// sub-protocol from the 5 primitives above, not a 6th COORDINATION_TARGETS
// entry (see crc-sync's board/tofi.js for the full list of
// structural differences: two independent exchanges per Strip, a distinct
// comms-transfer action, no jurisdiction transfer ever, a different strip
// type on the receiving side sharing one flightDataId).
//
// Unlike COORDINATION_TARGETS' fixed 1:1 stub, TOFI genuinely needs a
// picker: per the guide's own §4.1 Position table, TOFI is listed only for
// CTR among the ATC Positions built so far (not AP), but the MRU side has
// TWO candidates (TAC_C2, GCI) — CTR-initiated TOFI must let the controller
// choose. TAC_C2/GCI-initiated TOFI has exactly one candidate (CTR) and
// skips the picker, behaving like today's deterministic stub.
export const TOFI_COUNTERPARTS = {
  CTR:    [at('TAC_C2'), at('GCI')],
  TAC_C2: [at('CTR')],
  GCI:    [at('CTR')],
};
// The tables below name roles, never Position ids (DES-ROLES §4.2); the readers under them answer for a Position, by its
// role, in its own Facility. A Position the topology does not name has no role and is answered "no" / [].
//
// H2 / H40 (docs/adr/0080): the roles a working tactical role may hand
// a line back to — the only place it may transfer one. A mirror of
// crc-sync's TACTICAL_CAPABILITIES[*].handBackTo (authority/positions/tactical.js), held to it by
// client-mirror-parity.test.mjs (the efsp-nla-client.test.mjs precedent). A
// holder of only JTAC has no TAC_C2 tab to drag to, so the ⋯ menu offers it.
export const HAND_BACK_TO = { [ROLES.AIC]: [ROLES.TAC_C2], [ROLES.JTAC]: [ROLES.TAC_C2] };

// B2 (docs/adr/0080): AIC "works under TAC_C2's TOFI", so on an AIC-held line
// the TOFI dialogue is TAC_C2's. Mirror of crc-sync's TACTICAL_CAPABILITIES (authority/positions/tactical.js)
// `tofiAnsweredBy`, held to it by the drift test in efsp-ui-reachability.test.mjs.
export const TOFI_ANSWERED_BY = { [ROLES.AIC]: ROLES.TAC_C2 };

export const AIRSPACE_ENTRY_ROLES = [ROLES.AP, ROLES.CTR];

// The roles the server lets convert a DEPARTURE into its return ARRIVAL:
// they need both the ConvertToArrival op (authority/op-kinds.js) and the right to
// create an ARRIVAL Strip (canCreateStripType). efsp-coordination-client.test.mjs
// holds this to the server's tables.
export const CONVERT_TO_ARRIVAL_ROLES = [ROLES.AP, ROLES.CTR];

/** The Positions of `positionId`'s own Facility that hold one of these roles, in the Facility's order. */
function _positionsOfRoles(positionId, roles) {
  const facilityId = facilityOfPosition(positionId);
  return facilityId ? (roles || []).flatMap(role => positionsWithRole(facilityId, role)) : [];
}

/** The Positions a line held by `positionId` may be handed back to (HAND_BACK_TO, by its role): every one is a menu item. */
export function handBackTargetsFor(positionId) { return _positionsOfRoles(positionId, HAND_BACK_TO[roleOf(positionId)]); }

/** The Positions that answer TOFI on a line held by `positionId` (TOFI_ANSWERED_BY, by its role), [] when it answers itself. */
export function tofiAnswerersFor(positionId) {
  const role = TOFI_ANSWERED_BY[roleOf(positionId)];
  return role ? _positionsOfRoles(positionId, [role]) : [];
}

/** May a Strip owned by `positionId` be approved into an airspace by its owner (AIRSPACE_ENTRY_ROLES)? */
export function approvesAirspaceEntry(positionId) { return AIRSPACE_ENTRY_ROLES.includes(roleOf(positionId)); }

/** May `positionId` convert its DEPARTURE into the return ARRIVAL (CONVERT_TO_ARRIVAL_ROLES)? */
export function convertsToArrival(positionId) { return CONVERT_TO_ARRIVAL_ROLES.includes(roleOf(positionId)); }

