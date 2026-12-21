'use strict';

// What crc-sync's alerts say right now, sent whole by efsp-alerts (STATE-MODEL-PLAN-S4-ALERTS Task 2): one list of every
// kind, each record `{ id, kind, tracks, flights, audible, shownAt, suppressedAt?, ...the kind's own fields }`. Which
// alert stands is the server's; this only keeps the last list and reads it by kind or by track.

let efspAlerts = [];
let flashMs = null; // crc-sync's alerting.json display.flashSec, as the frame says it
let laOff = false;  // crc-sync says LA is off (no terrain cache for the theater)

/** Applies an efsp-alerts message: the complete current list. */
export function applyEfspAlerts(msg) {
  efspAlerts = (msg && Array.isArray(msg.alerts)) ? msg.alerts : [];
  if (msg && Number.isFinite(msg.flashSec)) flashMs = msg.flashSec * 1000;
  laOff = !!msg && msg.lowAltitude === 'OFF';
}

/** Whether crc-sync's low-altitude alert is off (the LA/CA/MCI list's `LA OFF`). */
export function lowAltitudeOff() { return laOff; }

/** How long a new line-0 item flashes, in ms, or undefined before the server said (the scope's own default). */
export function alertFlashMs() { return flashMs ?? undefined; }

/** Every current alert of the given kinds. */
export function alertsOfKind(...kinds) { return efspAlerts.filter(a => kinds.includes(a.kind)); }

/** Every current alert about this track, any kind. */
export function alertsForTrack(trackId) {
  if (trackId == null) return [];
  const id = String(trackId);
  return efspAlerts.filter(a => (a.tracks || []).includes(id));
}

/** The tag a conflict is shown with: `CA` or `MCI` (crc-sync's docs/adr/0118). */
export function conflictTag(c) { return c && c.kind === 'MCI' ? 'MCI' : 'CA'; }

/** The words for it: "Conflict Alert" or "Mode C Intruder". */
export function conflictName(c) { return c && c.kind === 'MCI' ? 'Mode C Intruder' : 'Conflict Alert'; }

/** Every current short-term conflict (CA and MCI). */
export function getAllEfspConflicts() { return alertsOfKind('CA', 'MCI'); }

/**
 * The conflicts this track is in, each seen from its side: { id, kind, other, otherCallsign, timeToCpaSec, minNm, vertFt,
 * shownAt, suppressedAt, suppressed }. crc-sync's docs/adr/0145: `shownAt` is this controller's ATC Positions it is shown
 * at, `suppressedAt` those of them where it was suppressed; `suppressed` when every one of them suppressed it.
 */
export function conflictAlertsForTrack(trackId) {
  if (trackId == null) return [];
  const id = String(trackId);
  return getAllEfspConflicts().filter(c => c.a === id || c.b === id).map(c => ({
    id: c.id,
    kind: c.kind === 'MCI' ? 'MCI' : 'CA',
    other: c.a === id ? c.b : c.a,
    otherCallsign: c.a === id ? c.bCallsign : c.aCallsign,
    timeToCpaSec: c.timeToCpaSec, minNm: c.minNm, vertFt: c.vertFt,
    shownAt: c.shownAt || [], suppressedAt: c.suppressedAt || [], suppressed: isAlertSuppressed(c),
  }));
}

/** crc-sync's docs/adr/0145: suppressed at every Position of this controller's that it is shown at. */
export function isAlertSuppressed(a) {
  const at = (a && a.suppressedAt) || [];
  const shown = (a && a.shownAt) || [];
  return at.length > 0 && shown.every(p => at.includes(p));
}

export function _resetAlertsState() {
  efspAlerts = [];
  flashMs = null;
  laOff = false;
}
