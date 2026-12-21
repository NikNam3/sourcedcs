'use strict';
import { getActingPositions, sendEfspAlertSuppress } from './efsp-ws.js';

// A controller's suppress of one alert (crc-sync's docs/adr/0145, H173 VQ-A; JO 7110.65BB para 5-14-6 c.1, 5-13-1 c.1(a)):
// for that alert only, at this controller's own Positions it is shown at. The server keeps it while the alert stands.
// Restore is the same command on a suppressed alert.
//
// crc-sync's docs/adr/0147 (H176): one suppress applies at every Position this controller is Primary at where the alert
// is shown (one person, one acknowledgement), so one frame goes out, named for the first of them.
//
// `alert` is an efsp-alerts record (or conflictAlertsForTrack()'s entry): its `shownAt` and `suppressedAt` name Positions,
// which the server filled in for this session. Nothing here names a Position of its own.

/** The Positions this controller acts at (Primary) where the alert is shown and not yet suppressed. */
export function alertSuppressTargets(alert, acting = getActingPositions()) {
  const at = (alert && alert.suppressedAt) || [];
  return ((alert && alert.shownAt) || []).filter(p => acting.includes(p) && !at.includes(p));
}

/** The Positions this controller acts at where the alert is suppressed. */
export function alertRestoreTargets(alert, acting = getActingPositions()) {
  return ((alert && alert.suppressedAt) || []).filter(p => acting.includes(p));
}

/** Suppresses the alert at this controller's Positions (the server applies it at each). Returns how many were sent. */
export function suppressAlert(alert) {
  const [first] = alertSuppressTargets(alert);
  if (!first) return 0;
  sendEfspAlertSuppress(first, alert.id, true);
  return 1;
}

/** Restores the alert at this controller's Positions it is suppressed at. Returns how many were sent. */
export function restoreAlert(alert) {
  const [first] = alertRestoreTargets(alert);
  if (!first) return 0;
  sendEfspAlertSuppress(first, alert.id, false);
  return 1;
}
