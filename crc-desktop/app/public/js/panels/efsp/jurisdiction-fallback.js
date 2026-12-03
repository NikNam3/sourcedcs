'use strict';

// Whose airspace the outside of every jurisdiction area is (crc-sync's `fallbackFacility`, efsp-airspaces.json, DES-ROLES
// §4.3, ADR 0172 §5): a Facility id, `null` (nobody's: control waits at the boundary), or not yet known (`undefined`: the
// snapshot did not name it). Configuration, not a shipped id. A leaf module: it imports nothing.

let _fallback; // undefined until a snapshot names it

/** The snapshot's `fallbackFacility`: a string or null; anything else (absent) is "not known". */
export function setJurisdictionFallback(v) {
  _fallback = typeof v === 'string' && v ? v : v === null ? null : undefined;
}

/** The fallback Facility id, null (nobody's), or undefined (not known). */
export function getJurisdictionFallback() { return _fallback; }

/** The clause naming whose the outside is: "it is <id>'s", "it is nobody's", or null when not known. */
export function fallbackClause(fallback = _fallback) {
  if (fallback === undefined) return null;
  return fallback === null ? 'it is nobody\'s' : `it is ${fallback}'s`;
}
