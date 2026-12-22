'use strict';

// The per-track inhibits the track panel offers (STATE-MODEL-PLAN-S4-ALERTS Tasks 13, 15; crc-sync alerts/inhibit-wire.js):
//   the tower's runway safety target inhibit (ASDE-X, the square), to a controller acting at one of its tower Positions
//   (crc-sync's towerPositions)
//   STARS's per-track LA inhibit, to a controller acting where an LA alert of the track is shown, or to lift it
// The server keeps each until lifted or the target leaves the picture, and decides who may.

import { alertsForTrack, isLaInhibited, isRunwayInhibited, towerPositions } from './efsp/alerts-state.js';
import { getActingPositions, sendAlertInhibit } from './efsp/efsp-ws.js';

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
  if (a) sendAlertInhibit(a.at, 'TARGET', a.on, trackId);
}

/**
 * @returns {{ label: string, on: boolean, at: string }|null} the LA key: where an LA alert of the track is shown at an
 *   acting Position (to inhibit), or, inhibited, at the first acting Position (crc-sync checks track control)
 */
export function laInhibitAction(trackId, { acting = getActingPositions(), alerts = alertsForTrack(trackId), inhibited = isLaInhibited(trackId) } = {}) {
  if (inhibited) return acting.length ? { label: 'LA ON', on: false, at: acting[0] } : null;
  const at = alerts.filter(a => a.kind === 'LA').flatMap(a => a.shownAt || []).find(p => acting.includes(p));
  return at ? { label: 'LA INHIBIT', on: true, at } : null;
}

export function toggleLaInhibit(trackId) {
  const a = laInhibitAction(trackId);
  if (a) sendAlertInhibit(a.at, 'LA', a.on, trackId);
}
