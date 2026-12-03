'use strict';
import { formatZuluHhmm } from '../../format.js';

// A posted Strip's plan marks (DES-V26 §3.3, docs/adr/0175). crc-sync posts a filed IFR plan as a Strip and links
// them: `strip.planNote` ('CHANGED' | 'CANCELLED' | null) says the filed plan changed or went when nothing on the Strip
// is overwritten: CHANGED or CANCELLED after the Strip was cleared; CHANGED also on a pinned PROPOSED /
// PENDING_CLEARANCE Strip (a controller edited its filed data or P-time) and for a refused re-route to another Facility
// (the Strip stays). A controller's Block edit clears it and acknowledges that version of the plan (crc-sync's
// planRef.acked). `flightData.planRef.realDepUtc` is the plan's proposed time in real-world UTC (epoch ms), while the
// Board's P-time (Block 6) is mission time (plan-post/plan-time.js). A Strip a controller made by hand has neither, and
// shows neither. Nothing here is a control (no buttons on a Strip's face).

const PLAN_NOTES = {
  CHANGED: {
    text: 'PLAN CHANGED',
    reason: 'The filed flight plan changed after the Strip was cleared. The Strip was not updated.',
  },
  CANCELLED: {
    text: 'PLAN CANCELLED',
    reason: 'The filed flight plan was cancelled after the Strip was cleared. The Strip stays.',
  },
};

/** The plan mark as an alert chip (strip-alerts.js): amber (tone 'attn', --efsp-attn), or [] for no note. */
export function planNoteAlertsFor(strip) {
  const note = strip && PLAN_NOTES[strip.planNote];
  if (!note) return [];
  return [{ key: 'planNote', tone: 'attn', legacy: 'efsp-plan-note', text: note.text, reason: note.reason }];
}

/** 'FILED 1930Z REAL' for a posted Strip's flight data, else null: the filed real-world time beside the mission P-time. */
export function filedRealTimeText(flightData) {
  const ms = flightData && flightData.planRef ? flightData.planRef.realDepUtc : null;
  const hhmm = typeof ms === 'number' && Number.isFinite(ms) ? formatZuluHhmm(ms) : '';
  return hhmm ? `FILED ${hhmm}Z REAL` : null;
}
