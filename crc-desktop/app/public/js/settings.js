'use strict';
// The client's settings: the defaults, the one `settings` object every module reads, and its localStorage load/save.
// Imports only settings-migrate.js, a leaf (DESK-GRAPH), so a rule or a panel can read a setting without importing `app.js`.

import { migrateSettings } from './settings-migrate.js';

const DEFAULTS = {
  radarDebug:    false,
  theme:         'GREY', // one of css/theme.css's; what a map draws is in settings-registry.js's keys (maps/map-settings.js)
  transitionAltFt: null,  // ft — how an ASSIGNED altitude is written. The theater's, from crc-sync's `theater` message (its docs/adr/0085); not a setting. Null until that message, or when no theater is known: there is no default (D10), so every reader writes plain feet
  radio:           null,  // the radio's preferences (radio/radio-prefs.js, S-RADIO-1 RQ17); null until first changed
  bullseyeOverride: {     // manual bullseye position override, per coalition
    blue: { enabled: false, lat: null, lon: null },
    red:  { enabled: false, lat: null, lon: null },
  },
  colRemarks:     '#c49cff',   // the data block's remarks line (track-label.js remarksColor, docs/adr/0165)
};

/** The themes, each a pair of classes on the page (css/theme.css). */
export const THEMES = { GREY: [], BLACK: ['black-white'], LIGHT: ['light'], WHITE: ['light', 'black-white'] };
export const isLight = () => (THEMES[settings.theme] ?? []).includes('light');

export let settings = { ...DEFAULTS };

export function loadSettings() {
  try {
    const raw = localStorage.getItem('crc-desktop-settings');
    if (raw) settings = { ...DEFAULTS, ...migrateSettings(JSON.parse(raw)) };
  } catch (_) {}
  // H15: headings are magnetic from crc-sync's model; the manual correction is gone.
  delete settings.hdgCorrection;
  // The transition altitude is the theater's, never a saved setting: a copy saved with the settings is not used (D10).
  settings.transitionAltFt = null;
  // The old APRT keys (crc-sync docs/adr/0189): the ATIS frequencies are the SOT's records (panels/airport/atis-freqs.js),
  // the runway the runway in use, the letter crc-sync's ATIS and the weather the mission's. A copy saved before is not kept.
  for (const key of ['aprtAtisFreq', 'aprtAtisVhfFreq', 'aprtAtisRwy', 'aprtAtisInfo', 'aprtManualWx']) delete settings[key];
  migratePar(settings);
}

/** ADR 0123: the single PAR elevation tolerance `parTolEl` becomes the upper limit; the lower one takes its own default. */
export function migratePar(s) {
  if (typeof s.parTolEl === 'number' && Number.isFinite(s.parTolEl) && s.parTolElHigh === undefined) s.parTolElHigh = s.parTolEl;
  delete s.parTolEl;
}

export function saveSettings() {
  localStorage.setItem('crc-desktop-settings', JSON.stringify(settings));
}
