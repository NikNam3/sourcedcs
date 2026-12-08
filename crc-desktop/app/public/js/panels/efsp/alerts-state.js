'use strict';

// What the monitors say is wrong right now, sent whole by efsp-alerts. Since state model stage 2 (Task 16) that is the
// short-term conflict alert only (crc-sync docs/adr/0118, 0145): the Strip, conformance, airspace and TOFI slices went
// with the old Board.

let efspConflicts = [];            // [{ id, kind: 'CA'|'MCI', a, b, aCallsign, bCallsign, intruder?, timeToCpaSec, minNm, vertFt, aAt, bAt, shownAt, suppressedAt }]

/** Applies an efsp-alerts message: the complete current conflict picture. */
export function applyEfspAlerts(msg) {
  efspConflicts = (msg && msg.conflictAlert) || [];
}

/** The tag a conflict is shown with: `CA` or `MCI` (crc-sync's docs/adr/0118). */
export function conflictTag(c) { return c && c.kind === 'MCI' ? 'MCI' : 'CA'; }

/** The words for it: "Conflict Alert" or "Mode C Intruder". */
export function conflictName(c) { return c && c.kind === 'MCI' ? 'Mode C Intruder' : 'Conflict Alert'; }

/** Every current short-term conflict. */
export function getAllEfspConflicts() { return efspConflicts; }

/**
 * The conflicts this track is in, each seen from its side: { id, kind, other, otherCallsign, timeToCpaSec, minNm, vertFt,
 * shownAt, suppressedAt, suppressed }.
 * `kind` is 'CA' (two tracked aircraft) or 'MCI' (a Mode C intruder against a tracked one), crc-sync's docs/adr/0118.
 * crc-sync's docs/adr/0145: `shownAt` is this controller's ATC Positions it is shown at, `suppressedAt` those of them where it
 * was suppressed; `suppressed` when every one of them suppressed it (it stops flashing, a grey CA stays).
 */
export function conflictAlertsForTrack(trackId) {
  if (trackId == null) return [];
  const id = String(trackId);
  return efspConflicts.filter(c => c.a === id || c.b === id).map(c => ({
    id: c.id,
    kind: c.kind === 'MCI' ? 'MCI' : 'CA',
    other: c.a === id ? c.b : c.a,
    otherCallsign: c.a === id ? c.bCallsign : c.aCallsign,
    timeToCpaSec: c.timeToCpaSec, minNm: c.minNm, vertFt: c.vertFt,
    shownAt: c.shownAt || [], suppressedAt: c.suppressedAt || [], suppressed: isConflictSuppressed(c),
  }));
}

/** crc-sync's docs/adr/0145: suppressed at every Position of this controller's that it is shown at. */
export function isConflictSuppressed(c) {
  const at = (c && c.suppressedAt) || [];
  const shown = (c && c.shownAt) || [];
  return at.length > 0 && shown.every(p => at.includes(p));
}

export function _resetAlertsState() {
  efspConflicts = [];
}
