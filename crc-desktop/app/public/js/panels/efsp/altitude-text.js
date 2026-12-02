'use strict';

// How a Strip writes an altitude block (human 2026-12-02). Pure, imports nothing.
//
// crc-sync stores a block in its one canonical text, `FL160-FL180` / `5000-8000` (altitude-band.js, docs/adr/0091). A
// paper strip writes it shorter, the two ends in hundreds of feet joined by B: `160B180`, `050B080`. That is what the
// Strip shows, so the cell fits beside SPEED; crc-sync reads the same text back (`B` is one of its block separators, and
// a bare three-digit end is hundreds of feet), so an edit that starts from it round-trips. Anything else (a single
// altitude, a limit such as `<080`, an end that is not whole hundreds) is shown as stored.

const BLOCK = /^(FL)?(\d{1,5})-(FL)?(\d{1,5})$/;

function _hundreds(isFlightLevel, digits) {
  if (isFlightLevel) return digits.padStart(3, '0');
  const ft = Number(digits);
  return ft % 100 === 0 && ft / 100 <= 999 ? String(ft / 100).padStart(3, '0') : null;
}

const TYPED_FL_BLOCK = /^FL(\d{3})-FL(\d{3})$/;

/**
 * While a controller types: `FL160-FL180` -> `160B180` once both flight levels are complete (three digits each), so a
 * half-typed `FL160-FL18` is never read as FL018. A block in feet is left as typed: its end is not complete until Enter.
 */
export function typedAltitudeText(text) {
  const m = TYPED_FL_BLOCK.exec(String(text == null ? '' : text).toUpperCase());
  return m ? `${m[1]}B${m[2]}` : text;
}

/** `FL160-FL180` -> `160B180`, `5000-8000` -> `050B080`; any other text unchanged. */
export function stripAltitudeText(text) {
  if (text == null) return text;
  const m = BLOCK.exec(String(text).trim().toUpperCase());
  if (!m) return text;
  const low = _hundreds(!!m[1], m[2]);
  const high = _hundreds(!!m[3], m[4]);
  return low && high ? `${low}B${high}` : text;
}
