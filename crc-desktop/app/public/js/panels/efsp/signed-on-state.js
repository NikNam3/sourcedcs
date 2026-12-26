'use strict';

// Which Positions this session is signed on at, and where it is Observer: the state efsp-ws.js writes (a sign-on, its
// ack, a coverage message) and the panels read. A leaf, so the radio panel can read it without pulling in the Board's
// state: the radio-only page (docs/adr/0161 §2) loads nothing of the strips.
//
// WP4A (docs/adr/0013): keyed by facilityId. Each Facility's signed-on set is independent server-side (a separate
// PositionStore per Facility). Position ids are globally unique, which is what lets the flat lists below be correct.

// No initial table (DES-ROLES §4.7): a Facility appears here when a sign-on names it.
let _byFacility = {};
let _observerKeys = new Set(); // 'facility/position' where the controller is Observer (coverage message)

let _coveredBy = {}; // facilityId -> { positionId -> the staffed Position that covers it }, crc-sync's word

export function setSignedOnAt(facilityId, positionIds) { _byFacility[facilityId] = [...positionIds]; }
/** The Facilities a sign-on has named, in the order they appeared. */
export function signedOnFacilityIds() { return Object.keys(_byFacility); }
export function setObserverKeys(keys) { _observerKeys = keys; }
export function observerKeys() { return _observerKeys; }

/** @param {string} facilityId @param {Array<{ positionId, coveredBy?: string|null }>} positions all of the Facility's, as crc-sync sends them */
export function setCoveredAt(facilityId, positions) {
  _coveredBy[facilityId] = Object.fromEntries(positions.filter(p => p.coveredBy).map(p => [p.positionId, p.coveredBy]));
}
/** The unstaffed Positions this controller answers for because of one they are Primary at. */
export function getCoveredPositions(facilityId) {
  const own = getActingPositions(facilityId);
  return Object.entries(_coveredBy[facilityId] ?? {}).filter(([, by]) => own.includes(by)).map(([id]) => id);
}

/** Every Position the server has this controller signed on at (Primary or Observer): what the Acting-As checkboxes show and what a new declaration extends. */
export function getSignedOnPositions(facilityId) {
  if (facilityId) return [...(_byFacility[facilityId] || [])];
  return Object.values(_byFacility).flat();
}

/**
 * The Positions this controller may ACT at: signed on and Primary. An Observer watches (crc-sync's docs/adr/0105 / the
 * GCLC finding), so it is offered no action and shows no COMBINED line. A Position the coverage message has not named
 * yet counts as Primary (sign-on just landed), and the coverage message that follows corrects it.
 *
 * @param {string} [facilityId] omit to get the flattened union across every Facility.
 */
export function getActingPositions(facilityId) {
  const facilities = facilityId ? [facilityId] : Object.keys(_byFacility);
  return facilities.flatMap(f => (_byFacility[f] || []).filter(p => !_observerKeys.has(`${f}/${p}`)));
}

/** Is the controller an Observer (not Primary) at this Position? */
export function isObserverAt(facilityId, positionId) { return _observerKeys.has(`${facilityId}/${positionId}`); }
