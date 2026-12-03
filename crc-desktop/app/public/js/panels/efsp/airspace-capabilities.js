'use strict';

// A HAND COPY of crc-sync's airspace authority rows (docs/adr/0098 §11; src/efsp/authority/airspace.js and the `airspace`
// column of src/efsp/authority/positions/*.js). The editor's Facility and Position pickers read the snapshot's Facility
// directory (facility-topology.js), empty before the first snapshot. tests/airspace-capabilities-parity.test.mjs reads
// the server's tables and compares (ARCH-D7). Proactive only: it exists so a controller is never offered an Edit that
// will be refused, and so the panel can say WHY an action is greyed out (ADR 0056). The server decides.
//
// A row is { create, edit, delete, use }:
//   create/edit/delete  'OWN'       the Position that IS the airspace's controllingPositionId
//                       'FACILITY'  any airspace whose controllingFacilityId is the Position's own Facility (no row uses it since crc-sync docs/adr/0119)
//                       'FREQUENCY' the airspace's usingPositionId is this Position: its control frequency only
//   use                 true        may schedule, request activation and release for an airspace whose usingFacilityId is the
//                                   Position's Facility (the `airspaceUse` capability, DA-7: TAC_C2; OPS, crc-sync docs/adr/0119) or whose usingPositionId is it

import { allFacilityIds, facilityIds as topologyFacilityIds, facilityOfPosition, isDerivedFacility, positionsOf, roleOf } from './facility-topology.js';
import { ROLES } from './roles.js';
export { allFacilityIds, facilityOfPosition, isDerivedFacility, positionsOf };

const ATC_OWN = { create: 'OWN', edit: 'OWN', delete: 'OWN', use: false };
/**
 * The `airspace` column of the Position families, by role (DES-ROLES §4.2). A Position whose role has no entry has no row
 * (it controls no airspace).
 */
export const AIRSPACE_ROWS = {
  [ROLES.OPS]: { create: null, edit: null, delete: null, use: true }, // crc-sync docs/adr/0119: the using agency, defines nothing
  [ROLES.CD]: { ...ATC_OWN }, [ROLES.GC]: { ...ATC_OWN }, [ROLES.LC]: { ...ATC_OWN }, [ROLES.AP]: { ...ATC_OWN }, [ROLES.CTR]: { ...ATC_OWN },
  [ROLES.TAC_C2]: { create: null, edit: null, delete: null, use: true },
};

/** A RANGES Position (role RANGE, class USING_AGENCY): its control frequency, and use. */
export const CLASS_ROWS = {
  USING_AGENCY: { create: null, edit: 'FREQUENCY', delete: null, use: true },
};

const NO_ROW = { create: null, edit: null, delete: null, use: false };

/** Every Facility id a definition may name as controlling or using (RANGES is not one: it has no panel of its own). */
export function facilityIds() { return topologyFacilityIds(); }

/** The registry's row for one Position: its family's row merged over its class's row. */
export function airspaceRowOf(positionId) {
  if (!positionId) return { ...NO_ROW };
  const role = roleOf(positionId);
  const cls = role === ROLES.RANGE ? CLASS_ROWS.USING_AGENCY : {};
  return { ...NO_ROW, ...cls, ...((role && AIRSPACE_ROWS[role]) || {}) };
}

function _scopeAllows(scope, def, positionId) {
  if (scope === 'OWN') return def.controllingPositionId === positionId;
  if (scope === 'FACILITY') return facilityOfPosition(positionId) === def.controllingFacilityId;
  return false;
}

/** The roles that edit the carrier's state (crc-sync authority/positions/carrier.js `editsCarrierState`, H119). */
export const CARRIER_STATE_EDITOR_ROLES = [ROLES.CV_MARSHAL, ROLES.CV_PRIFLY];

/**
 * A JURISDICTION area (crc-sync docs/adr/0125, authority/airspace.js `_jurisdictionAuthority`): no Position creates or
 * deletes one; its controlling Position edits it, and a carrier circle also CV_PRIFLY and CV_MARSHAL.
 */
function _jurisdictionAuthority(positionId, action, def) {
  if (action !== 'edit' || !positionId) return null;
  if (def.controllingPositionId === positionId) return 'ALL';
  const onHull = !!(def.geometry && def.geometry.centre && typeof def.geometry.centre.hullId === 'string');
  return onHull && CARRIER_STATE_EDITOR_ROLES.includes(roleOf(positionId)) && facilityOfPosition(positionId) === def.controllingFacilityId ? 'ALL' : null;
}

/**
 * 'ALL' (any field), 'FREQUENCY' (control frequency only) or null, for one Position creating/editing/deleting `def`.
 * @param {string} positionId
 * @param {'create'|'edit'|'delete'} action
 */
export function definitionAuthority(positionId, action, def) {
  if (def && def.kind === 'JURISDICTION') return _jurisdictionAuthority(positionId, action, def);
  const scope = airspaceRowOf(positionId)[action];
  if (_scopeAllows(scope, def, positionId)) return 'ALL';
  if (action === 'edit' && scope === 'FREQUENCY' && def.usingPositionId === positionId) return 'FREQUENCY';
  return null;
}

/**
 * Which of the signed-on Positions acts for `action` on `def`, and with what reach: the one with 'ALL' first, then 'FREQUENCY'.
 * Among those with 'ALL', the draft's controlling Position goes first when it is held (LT-AIRSPACE-FIX T27: OPS + CTR
 * combined acts as CTR for a CENTER airspace, and stays right once only the controlling Position may define one).
 * @returns {{positionId:string, scope:'ALL'|'FREQUENCY'}|null}
 */
export function authorityFor(signedOnPositionIds, action, def) {
  let best = null;
  const held = signedOnPositionIds || [];
  const order = held.includes(def.controllingPositionId) ? [def.controllingPositionId, ...held.filter(p => p !== def.controllingPositionId)] : held;
  for (const positionId of order) {
    const scope = definitionAuthority(positionId, action, def);
    if (scope === 'ALL') return { positionId, scope };
    if (scope && !best) best = { positionId, scope };
  }
  return best;
}

/** Is `positionId` the controlling Position of `def`? */
export function isControlling(def, positionId) { return def.controllingPositionId === positionId; }

/** Does `positionId` act for the using side of `def` (a using Facility's `use` Positions, a using Position, else the controlling Position)? */
export function isUsing(def, positionId) {
  if (def.usingFacilityId) return !!airspaceRowOf(positionId).use && facilityOfPosition(positionId) === def.usingFacilityId;
  if (def.usingPositionId) return def.usingPositionId === positionId;
  return isControlling(def, positionId);
}

/**
 * The signed-on Position that acts for the using side of `def`, or null: the only held one that does (DES-ROLES §8b). Two
 * held (two `use` Positions of the using Facility) are null, never the first: the using side's actions are not offered
 * until one is released (the shipped files give a using Facility one `use` Position).
 */
export function usingPositionFor(signedOnPositionIds, def) {
  const using = (signedOnPositionIds || []).filter(p => isUsing(def, p));
  return using.length === 1 ? using[0] : null;
}

/** The signed-on Position that is the controlling Position of `def`, or null. A Position id is globally unique, so at most one held Position matches: the find picks nothing. */
export function controllingPositionFor(signedOnPositionIds, def) {
  return (signedOnPositionIds || []).find(p => isControlling(def, p)) || null;
}

/**
 * The Positions a session could create an airspace as, with the scope each has: [{positionId, scope:'OWN'|'FACILITY'}].
 * "+ New airspace" shows only when this is non-empty.
 */
export function createPositionsFor(signedOnPositionIds) {
  const out = [];
  for (const positionId of signedOnPositionIds || []) {
    const scope = airspaceRowOf(positionId).create;
    if (scope) out.push({ positionId, scope });
  }
  return out;
}

/**
 * The Position a create of `def` is sent as (T27): the draft's controlling Position when held, else a held Position the rows
 * let create it, else the only Position that may create at all (the server decides, and its refusal names who may).
 * Several creators and none named by the draft: null (the editor shows `?` until CTRL POSITION is picked; DES-ROLES §8b).
 * @returns {string|null}
 */
export function createActingPositionFor(signedOnPositionIds, def) {
  const a = authorityFor(signedOnPositionIds, 'create', def || {});
  if (a) return a.positionId;
  const creators = createPositionsFor(signedOnPositionIds);
  return creators.length === 1 ? creators[0].positionId : null;
}

/** The controlling Facility/Position a new airspace's draft starts with: the only choice, else none (nothing preselected among several). */
export function preselectedController(signedOnPositionIds) {
  const choices = controllingChoicesFor(signedOnPositionIds);
  return choices.length === 1 ? choices[0] : null;
}

/** The controlling Facility/Position pairs this session may name when creating: OWN = itself, FACILITY = any Position of its Facility. */
export function controllingChoicesFor(signedOnPositionIds) {
  const out = [];
  const add = (facilityId, positionId) => { if (!out.some(c => c.facilityId === facilityId && c.positionId === positionId)) out.push({ facilityId, positionId }); };
  for (const { positionId, scope } of createPositionsFor(signedOnPositionIds)) {
    const facilityId = facilityOfPosition(positionId);
    if (scope === 'OWN') add(facilityId, positionId);
    else for (const p of positionsOf(facilityId)) add(facilityId, p);
  }
  return out;
}

// ── transit through active SUA (crc-sync docs/adr/0128, H151): a hand copy of authority/airspace.js's decider rule ──

/** The airspace types a transit is requested and decided for (crc-sync TRANSIT_TYPES). */
export const TRANSIT_TYPES = ['MOA', 'WARNING', 'RESTRICTED'];

/** The roles of the Positions of class MRU (crc-sync's Facility configs `positionClasses`; the parity test reads them). */
export const MRU_ROLES = [ROLES.TAC_C2, ROLES.GCI];

/**
 * Who decides a transit of `def` (H151 MT-Q1 a): the using Facility's MRU Positions with the airspace-use row (TAC_C2),
 * else the controlling Position. The server decides; the card also carries the server's own list (`transitDeciders`).
 */
export function transitDeciders(def) {
  if (def && def.usingFacilityId) {
    const mru = positionsOf(def.usingFacilityId).filter(p => MRU_ROLES.includes(roleOf(p)) && airspaceRowOf(p).use);
    if (mru.length) return mru;
  }
  return def && def.controllingPositionId ? [def.controllingPositionId] : [];
}

/** Is `airspace` (a record) one a transit is decided for: an AREA of a transit type? */
export function isTransitAirspace(airspace) {
  const def = (airspace && airspace.definition) || {};
  return (def.kind || 'AREA') === 'AREA' && TRANSIT_TYPES.includes(def.type);
}
