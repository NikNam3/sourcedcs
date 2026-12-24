'use strict';

// RADIO: the radio's setup (radio/radio-setup.js, the radio-only window's too). It works with the RADIO panel closed.

import * as engine from '../../radio/radio-engine.js';
import { audioOptionsOf, getRadioPrefs, onRadioPrefsChanged } from '../../radio/radio-prefs.js';
import { bindRadioPrefsToSettings } from '../../radio/radio-prefs-storage.js';
import { setRadioPanelIsClient } from '../../radio/radio-ptt.js';
import { buildRadioSetup } from '../../radio/radio-setup.js';

export function buildRadioTab() {
  bindRadioPrefsToSettings();
  setRadioPanelIsClient(true);
  const setup = buildRadioSetup(engine);
  const tell = () => engine.setAudioOptions(audioOptionsOf(getRadioPrefs()));
  onRadioPrefsChanged(tell);
  tell();
  return { elements: [setup.element] };
}
