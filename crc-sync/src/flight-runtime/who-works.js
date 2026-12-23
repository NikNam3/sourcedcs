'use strict';

// Who works a Position now (docs/superpowers/specs/2026-12-22-center-overflights-design.md §3), worked out when asked and
// never stored. The first that fits:
//   HUMAN      a human answers there: signed on, covering it through the Facility's ladder, or in the 15 s grace of a lost
//              connection (staffing.js `staffed`), or a staffed Center covering an empty approach (approach-cover.js, H284)
//   AUTOMATIC  nobody does, and the Position's role has an automatic controller (AUTOMATIC_ROLES; its duties are
//              src/automation/'s)
//   NOBODY     neither
// After a restart every Position looks empty until its controller is back, so none is AUTOMATIC before the sign-on grace is
// over (store/release-revert.js graceOver, H190). `staffed` itself keeps its meaning: a human can answer.

const { ROLES } = require('../facility/roles.js');

/** The roles an automatic controller works. */
const AUTOMATIC_ROLES = Object.freeze([ROLES.CTR]);

/**
 * @param {{ staffed(pos): boolean, coverOf(pos): string[], roleOf(pos): string|null, startGraceOver(): boolean }} deps
 * @returns {(pos: string) => 'HUMAN'|'AUTOMATIC'|'NOBODY'}
 */
function createWhoWorks({ staffed, coverOf, roleOf, startGraceOver }) {
  return (pos) => {
    if (staffed(pos) || coverOf(pos).some(staffed)) return 'HUMAN';
    return AUTOMATIC_ROLES.includes(roleOf(pos)) && startGraceOver() ? 'AUTOMATIC' : 'NOBODY';
  };
}

module.exports = { AUTOMATIC_ROLES, createWhoWorks };
