'use strict';

// Who gets the filed plans of a towered field (questions.md Q21; ADR 0212): the one Position with role CD working it. A
// field without a clearance delivery position has its ground controller do that work (local; JO 7210.3 2-6-5 lets a
// facility combine positions), so there it is the one GC. Several of the role that
// counts is no target, never a first match: checks.js refuses such a file.

const { ROLES } = require('./roles.js');

/**
 * @param {string[]} positions the Positions working the field
 * @param {(positionId: string) => string} roleOf
 * @returns {{ positionId: string|null, role: string, working: string[] }} the target, the role that counted, who has it
 */
function postingTarget(positions, roleOf) {
  const withRole = (role) => positions.filter(p => roleOf(p) === role);
  const cd = withRole(ROLES.CD);
  const [role, working] = cd.length ? [ROLES.CD, cd] : [ROLES.GC, withRole(ROLES.GC)];
  return { positionId: working.length === 1 ? working[0] : null, role, working };
}

module.exports = { postingTarget };
