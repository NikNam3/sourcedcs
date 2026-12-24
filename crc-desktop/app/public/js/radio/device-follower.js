'use strict';

// Keeps the engine on the microphone and the speaker the controller chose, as devices come and go. The radio panel has one for as long as
// it lives; the setup has another, to list what there is (radio-setup.js).

import { devicesByKind, deviceSelection } from './device-choice.js';
import { getRadioPrefs } from './radio-prefs.js';

/**
 * @param {object} engine  setDevices
 * @param {(now: { present: object, devices: object, notes: string[] }) => void} [onChange]
 * @returns {{ apply: () => void, present: () => object, dispose: () => void }} apply: the choice changed
 */
export function followDevices(engine, onChange = () => {}) {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
  let present = { inputs: [], outputs: [] };
  function apply() {
    const { devices } = getRadioPrefs(), selection = deviceSelection(devices, present);
    onChange({ present, devices, notes: selection.notes });
    engine.setDevices(selection.engine);
  }
  async function refresh() {
    if (media?.enumerateDevices) {
      try { present = devicesByKind(await media.enumerateDevices()); } catch { present = { inputs: [], outputs: [] }; }
    }
    apply();
  }
  media?.addEventListener?.('devicechange', refresh);
  refresh();
  return { apply, present: () => present, dispose() { media?.removeEventListener?.('devicechange', refresh); } };
}
