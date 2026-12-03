'use strict';

// A carrier facility file's `approachButtons` (docs/wip/DES-ROLES.md §4.3a): the radio button each approach lane is worked
// on, which the Marshal reads out at check-in ("APPR 15"). [SOURCE-DEFINED], the squadron's: data, not code, so a second
// carrier names its own. Optional; `{ <CV_APP Position of this file>: integer 1..99 }`. Pure.

const { ROLES } = require('./authority/roles');

const MIN_BUTTON = 1;
const MAX_BUTTON = 99;

/** @returns {string|null} the first problem with `candidate.approachButtons`, or null */
function checkApproachButtons(candidate) {
  const buttons = candidate.approachButtons;
  if (buttons === undefined) return null;
  if (!buttons || typeof buttons !== 'object' || Array.isArray(buttons)) return 'approachButtons must be an object { <CV_APP Position>: button }';
  for (const [positionId, button] of Object.entries(buttons)) {
    if (!candidate.positions.includes(positionId)) return `approachButtons names ${positionId}, which is not a Position of this file`;
    const role = candidate.positionRoles && candidate.positionRoles[positionId];
    if (role !== ROLES.CV_APP) return `approachButtons names ${positionId}, whose role is ${role}, not ${ROLES.CV_APP}`;
    if (!Number.isInteger(button) || button < MIN_BUTTON || button > MAX_BUTTON) {
      return `approachButtons.${positionId} must be a whole button number ${MIN_BUTTON}..${MAX_BUTTON}, not ${JSON.stringify(button)}`;
    }
  }
  return null;
}

module.exports = { checkApproachButtons };
