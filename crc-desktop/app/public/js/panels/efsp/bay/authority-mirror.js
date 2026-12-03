'use strict';
import { COORDINATION_OP_KINDS, HANDOFF_DIRECTION } from '../efsp-nla.js';
import { facilityOfPosition, handoffTargetsFor, positionsWithRole, receivesStripType, roleOf, tofiPartnersOf } from '../facility-topology.js';
import { ROLES } from '../roles.js';


// ── WP4A: cross-Facility coordination (guide §4.6, docs/adr/0015-0016), from the topology (DES-ROLES §4.2a) ──
//
// HANDOFF/POINT_OUT/TRAFFIC/OPERATIONAL_REQUEST/AIT go to another Facility's Position the snapshot's topology names:
// a HANDOFF follows its strip type's direction (efsp-nla.js HANDOFF_DIRECTION, the server's `handoffDirection`), the
// other four take the 'BOTH' targets. A HANDOFF target is kept only if its `receives` names the Strip's type (the
// server's handoffTargets rule, receipt-bay module: the Marshal is an arrivalFrom target but takes no OVERFLIGHT). The
// server refuses a HANDOFF outside the topology (NOT_IN_TOPOLOGY). Several
// targets are a choice the controller makes (bay/target-picker.js), never the first.
//
// A target answers only the primitives its grant holds (docs/adr/0101: the carrier's Marshal takes a HANDOFF and
// nothing else; the server refuses the rest, board/coordination.js). PRIMITIVES_TAKEN names the roles that take fewer than
// all five, by role (absent: all five); efsp-coordination-client.test.mjs holds it to the server's grants. The tower takes
// a HANDOFF only: the Center's arrival at a field without approach control (the human's ruling of 2026-12-03).
//
// TOFI (guide §4.6.3) is a different sub-protocol (crc-sync's board/tofi.js): its targets are the owner's
// `tofiPartners` (CTR has two, TAC_C2 and GCI one each). A Position the topology does not name coordinates nothing.

export const PRIMITIVES_TAKEN = { [ROLES.CV_MARSHAL]: ['HANDOFF'], [ROLES.LC]: ['HANDOFF'] };

/** Does a Position answer this coordination primitive (PRIMITIVES_TAKEN, by its role)? */
export function takesPrimitive(positionId, primitive) {
  const taken = PRIMITIVES_TAKEN[roleOf(positionId)];
  return !taken || taken.includes(primitive);
}

// The sender's side: a role proposes only the primitives the server grants it (canMutate, then the PROPOSE action,
// docs/adr/0101), absent: none. A topology entry is not a grant: a field with no AP names its LC in departureHandoff for
// the NLA's own handoff (crc-sync nla-handoff.js), and LC proposes nothing (its HANDOFF is a receiver's). efsp-coordination-client.test.mjs holds it.
export const PRIMITIVES_PROPOSED = { [ROLES.AP]: COORDINATION_OP_KINDS, [ROLES.CTR]: COORDINATION_OP_KINDS };

/** May a Position propose this coordination primitive (PRIMITIVES_PROPOSED, by its role)? */
export function proposesPrimitive(positionId, primitive) { return (PRIMITIVES_PROPOSED[roleOf(positionId)] || []).includes(primitive); }

/** Where a `primitive` proposed on this Strip may go, `{ facilityId, positionId }[]` in the topology's order. */
export function coordinationTargetsFor(strip, primitive) {
  if (!strip || !proposesPrimitive(strip.ownerPositionId, primitive)) return [];
  const direction = primitive === 'HANDOFF' ? HANDOFF_DIRECTION[strip.stripType] : 'BOTH';
  if (!direction) return [];
  return handoffTargetsFor(strip.ownerPositionId, direction).filter(t => takesPrimitive(t.positionId, primitive)
    && (primitive !== 'HANDOFF' || receivesStripType(t.positionId, strip.stripType)));
}

/** Does this Strip's owner coordinate with any other Facility at all (what puts "Coordinate…" on its menu)? */
export function hasCoordinationTargets(strip) {
  return !!strip && COORDINATION_OP_KINDS.some(k => proposesPrimitive(strip.ownerPositionId, k))
    && handoffTargetsFor(strip.ownerPositionId, 'BOTH').length > 0;
}

/** The TOFI counterparts of this Strip's owner, `{ facilityId, positionId }[]` ([] when it has none). */
export function tofiTargetsFor(strip) { return strip ? tofiPartnersOf(strip.ownerPositionId) : []; }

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

