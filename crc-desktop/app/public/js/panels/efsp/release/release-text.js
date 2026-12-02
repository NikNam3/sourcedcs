'use strict';
import { formatZuluHhmm } from '../../../format.js';

// What the release says on a Strip and on departure's lines (crc-sync docs/adr/0174, DES-RELEASE-2 §3.3-3.5, mockup
// scenes 3 and 5). Pure: reads the Strip's `release` stamp (the server's, crc-sync release/release-gate.js) and a
// request record. No phraseology: short Strip text, the way the other fields read.

// The stamp's sources that need nobody's attention: one controller with the whole stack (SELF) and the standing
// release of an AUTO runway. RELEASE (14A) is not on the face for them (§3.7 rows 1 and 2).
const QUIET_SOURCES = new Set(['SELF', 'AUTO']);
const RELEASED_STATES = new Set(['RELEASED', 'RELEASE_TIME']);

/** Is the flight released for its takeoff clearance now (released, or a release time, and not void)? */
export function isReleasedStamp(stamp) {
  return !!stamp && RELEASED_STATES.has(stamp.state) && !stamp.void;
}

/** Whether RELEASE (14A) is on the Strip's face: a stamp that says something (not SELF, not AUTO). */
export function releaseFieldShown(stamp) {
  return !!stamp && !QUIET_SOURCES.has(stamp.source);
}

/**
 * The 14A text: `RELL` (released) or `RELL 1432` (released, void 1432), `REL 1440` (release time), `HOLD +10` (held,
 * expect 10 min) or `HOLD` (held, or released only on request and not yet), `EDCT`, `CFR`; '' when there is no stamp.
 */
export function releaseFieldText(stamp) {
  if (!stamp) return '';
  const hhmm = (ms) => formatZuluHhmm(ms);
  switch (stamp.state) {
    case 'RELEASED': return stamp.voidTimeUtc != null ? `RELL ${hhmm(stamp.voidTimeUtc)}` : 'RELL';
    case 'RELEASE_TIME': return stamp.releaseTimeUtc != null ? `REL ${hhmm(stamp.releaseTimeUtc)}` : 'REL';
    case 'HOLD_FOR_RELEASE': return Number.isInteger(stamp.expectDelayMin) ? `HOLD +${stamp.expectDelayMin}` : 'HOLD';
    case 'RELEASE_REQUIRED': return 'HOLD';
    case 'EDCT': return 'EDCT';
    case 'CALL_FOR_RELEASE': return 'CFR';
    default: return String(stamp.state || '');
  }
}

/** Amber (a problem): the release is void, or departure took back a release the tower had (§3.4, §3.5). */
export function releaseFieldAttn(stamp) {
  return !!stamp && (!!stamp.void || !!stamp.revoked);
}

/**
 * REQ REL on LC's Strip (§3.4): only to ask again or early, never while the flight is released, never while a request is
 * open (the request goes by itself), never for CD's own times. So: not asked, and either released only on request or
 * void.
 */
export function offersRequestRelease(stamp) {
  if (!stamp || stamp.source === 'SELF' || stamp.requested) return false;
  return stamp.state === 'RELEASE_REQUIRED' || !!stamp.void;
}

/** A request's line under "Released, not yet airborne": `{ acid, runway, restrictions, voidText, when, attn }`. */
export function releaseLineModel(request, now) {
  const a = request.answer || {};
  const voidAt = Number.isFinite(a.voidTimeUtc) ? a.voidTimeUtc : null;
  const passed = voidAt !== null && now >= voidAt;
  const hdgAlt = a.heading || a.altitude ? `${a.heading || '—'} / ${a.altitude || '—'}` : '—';
  const voidText = voidAt === null ? 'no void' : `void ${formatZuluHhmm(voidAt)}${passed ? ' passed' : ''}`;
  const kind = request.state === 'RELEASE_TIME' && Number.isFinite(a.releaseTimeUtc) ? `rel at ${formatZuluHhmm(a.releaseTimeUtc)}` : 'released';
  return {
    acid: (request.flight && request.flight.acid) || request.flightDataId,
    runway: request.runwayEnd ? `RWY ${request.runwayEnd}` : '',
    restrictions: hdgAlt,
    voidText,
    when: `${kind}${Number.isFinite(a.at) ? ` ${formatZuluHhmm(a.at)}` : ''}${a.standing ? ' (auto)' : ''}`,
    attn: passed,
  };
}

/** The card's TYPE text, `2/F16` (the count only when more than one). */
export function cardTypeText(flight) {
  if (!flight) return '';
  const n = Number.isInteger(flight.flightSize) && flight.flightSize > 1 ? `${flight.flightSize}/` : '';
  return `${n}${flight.aircraftType || ''}`;
}

/** How long a request has waited, `m:ss`. */
export function waitedText(requestedAt, now) {
  if (!Number.isFinite(requestedAt)) return '';
  const s = Math.max(0, Math.floor((now - requestedAt) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
