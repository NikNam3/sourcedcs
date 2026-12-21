'use strict';

// The tower's per-target inhibit of the runway safety logic (STATE-MODEL-PLAN-S4-ALERTS Task 13; ASDE-X's target
// inhibit, the square): offered in the track panel to a controller acting at one of its tower Positions (crc-sync's
// towerPositions). The server keeps it until lifted or the target leaves the picture.

import { isRunwayInhibited, towerPositions } from './efsp/alerts-state.js';
import { getActingPositions, sendRunwayInhibit } from './efsp/efsp-ws.js';

/**
 * @returns {{ label: string, on: boolean, at: string }|null} the key the track panel shows, or none
 */
export function runwayInhibitAction(trackId, { tower = towerPositions(), acting = getActingPositions(), inhibited = isRunwayInhibited(trackId) } = {}) {
  const at = tower.find(p => acting.includes(p));
  if (!at) return null;
  return inhibited ? { label: 'RWY ALERTS ON', on: false, at } : { label: 'RWY INHIBIT', on: true, at };
}

export function toggleRunwayInhibit(trackId) {
  const a = runwayInhibitAction(trackId);
  if (a) sendRunwayInhibit(a.at, 'TARGET', a.on, trackId);
}
