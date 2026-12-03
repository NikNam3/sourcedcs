'use strict';

// A carrier Facility's approach lanes (crc-sync DES-ROLES §4.3a): the CV_APP Positions in the order the Marshal stack feeds
// them (the facility file's `receivers` alternate, facility-topology.js feedOrder), each with what the Marshal panel shows:
// its label ("APP 1", from the Position's letter), its letter on the Case I picture (A, B, ... in feed order) and its radio
// button (the file's `approachButtons`). No lane id is written here: a second carrier has its own.

import { approachButtonsOf, feedOrder } from './facility-topology.js';
import { getEfspPositionLetter } from './efsp-state.js';
import { ROLES } from './roles.js';

const PICTURE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * @param {string|null} facilityId a carrier Facility
 * @returns {{positionId:string, label:string, letter:string, button:number|null}[]} [] for a Facility with no lanes
 */
export function carrierLanes(facilityId) {
  const lanes = (facilityId && feedOrder(facilityId, ROLES.CV_APP)) || [];
  const buttons = approachButtonsOf(facilityId);
  return lanes.map((positionId, i) => {
    const letter = getEfspPositionLetter(positionId);
    return {
      positionId,
      label: letter ? `APP ${letter}` : positionId,
      letter: PICTURE_LETTERS[i] || String(i + 1),
      button: Number.isFinite(buttons[positionId]) ? buttons[positionId] : null,
    };
  });
}
