'use strict';

// Which airport the APRT panel's saved fields belong to. They are keyed on the ICAO and on nothing else: there is no
// fallback key. crc-sync can send the mission data before the theater is known, with every `icao` null, and a
// second message with the ICAOs filled in. Until then the selected airport has no key: the panel shows it read-only
// and saves nothing, and the next mission data swaps in the same airport (found by its name) with its ICAO.
// A leaf apart from view-state.js, which it writes.

import { _aprtSelectedApt, _setAprtSelectedApt, _setSelectedApt, selectedApt } from '../view-state.js';

/** The key an airport's saved APRT fields go under: its ICAO, or null while it has none. Never the name. */
export function aprtKeyOf(apt) {
  return (apt && apt.icao) || null;
}

/** `selected` found again by its name in `airports`; the old object when the list does not have it (or nothing is selected). */
export function reselectByName(selected, airports) {
  if (!selected) return selected;
  const found = (airports || []).find(a => a && a.name === selected.name);
  return found || selected;
}

/**
 * New mission data: the APRT panel's airport and the topbar's are looked up again, so a later message's ICAO is
 * picked up. Returns true when the APRT panel's airport changed (its fields are then read again).
 */
export function reselectAirports(airports) {
  const aprt = reselectByName(_aprtSelectedApt, airports);
  _setSelectedApt(reselectByName(selectedApt, airports));
  if (aprt === _aprtSelectedApt) return false;
  _setAprtSelectedApt(aprt);
  return true;
}

/** The APRT inputs that are saved per airport: read-only while the airport has no key. */
export const APRT_SAVED_INPUT_IDS = Object.freeze([
  'aprt-wx-vis',
  'aprt-cld-1-cov', 'aprt-cld-1-base', 'aprt-cld-2-cov', 'aprt-cld-2-base', 'aprt-cld-3-cov', 'aprt-cld-3-base',
  'aprt-atis-freq', 'aprt-atis-vhf-freq', 'aprt-atis-info', 'aprt-atis-rwy',
]);

/** Disables the saved inputs while `apt` has no key (the browser's own grey, no warning); enables them otherwise. */
export function applyAprtEditable(apt, doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return;
  const readOnly = !!apt && aprtKeyOf(apt) == null;
  for (const id of APRT_SAVED_INPUT_IDS) {
    const el = doc.getElementById(id);
    if (el) el.disabled = readOnly;
  }
}
