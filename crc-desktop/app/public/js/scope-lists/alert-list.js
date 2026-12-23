'use strict';

// The LA/CA/MCI list (TC-17-61; vNAS "LA/CA/MCI list"): a STARS system list naming the tracks in a low-altitude,
// conflict or Mode C intruder alert shown at this scope, one row per alert, kind then callsigns. A suppressed alert is
// not listed (5-14-6 c.1 suppresses its display). `LA OFF` in the title when crc-sync says LA is off (no terrain).

import { alertsOfKind, isAlertSuppressed, lowAltitudeOff } from '../panels/efsp/alerts-state.js';
import { mountListFrame } from './list-frame.js';

const KINDS = ['LA', 'CA', 'MCI'];

/** @returns {{ id:string, text:string }[]} */
export function alertListRows(alerts) {
  return alerts.filter(a => KINDS.includes(a.kind) && !isAlertSuppressed(a)).map(a => ({
    id: a.id,
    text: [a.kind, ...(a.kind === 'LA' ? [a.callsign] : [a.aCallsign, a.bCallsign])].filter(Boolean).join(' '),
  }));
}

export function alertListTitle(laOff) { return laOff ? 'LA/CA/MCI  LA OFF' : 'LA/CA/MCI'; }

export function mountAlertList(view) {
  return mountListFrame(view, {
    key: 'alerts', fallback: { x: 8, y: 48 },
    title: () => alertListTitle(lowAltitudeOff()),
    keepsEmpty: lowAltitudeOff, // LA OFF is news without an alert
    rows: () => alertListRows(alertsOfKind(...KINDS)),
  });
}
