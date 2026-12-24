'use strict';

// The radio's setup: the settings' RADIO tab, and the SETUP section of the radio-only window. Ported from the old panel's SRS settings tab (S-RADIO-2 RQ18, everything but
// intercom): microphone and speaker (with TEST), input and output gain, the PTT key, the intercom PTT key (none until
// set, docs/adr/0166 §1) and the maximum transmit time, the TX sound set and the background noise. Built once per mount and kept (the rows above it are rebuilt, this is not),
// so a select being used is never redrawn under the pointer. The devices follow what is plugged in (device-follower.js).

import { el } from './radio-dom.js';
import { resolveDevice } from './device-choice.js';
import { followDevices } from './device-follower.js';
import {
  GAIN_MAX, GAIN_MIN, SOUND_SETS, getRadioPrefs, onRadioPrefsChanged, updateRadioPrefs, withAudioOptions, withDevices,
  withIntercomPttKey, withMaxTx, withPttKey,
} from './radio-prefs.js';
import { onOffButton } from '../value-button.js';
import { buildGlobalPttSetup } from './global-ptt-setup.js';
import { buildInputLevel } from './input-level.js';
import { buildPttKeyButton } from './ptt-key-button.js';
import { PTT_MAX_TX_DEFAULT_S, PTT_MAX_TX_MAX_S, PTT_MAX_TX_MIN_S, clampMaxTxSeconds } from '../ptt-controller.js';

function settingRow(label, ...controls) {
  const row = el('div', 'radio-setup-row');
  row.appendChild(el('span', 'radio-setup-label', label));
  const c = el('span', 'radio-setup-controls');
  c.append(...controls);
  row.appendChild(c);
  return row;
}

function slider(label, value, { min, max, step, text }, onChange) {
  const s = el('input', 'radio-gain', null, { type: 'range', 'aria-label': label, min, max, step, value });
  const lbl = el('span', 'radio-vol-lbl', text(Number(value)));
  s.addEventListener('input', () => { lbl.textContent = text(Number(s.value)); });
  s.addEventListener('change', () => onChange(Number(s.value)));
  return [s, lbl];
}
const GAIN = { min: GAIN_MIN, max: GAIN_MAX, step: 0.1, text: v => `${v.toFixed(1)}×` };
const MAX_TX = { min: PTT_MAX_TX_MIN_S, max: PTT_MAX_TX_MAX_S, step: 5, text: v => `${v} s` };

/**
 * @param {object} engine  setDevices, setAudioOptions, testMic
 * @returns {{ element: HTMLElement, dispose(): void }}
 */
export function buildRadioSetup(engine) {
  const root = el('div', 'radio-setup');
  const prefs = getRadioPrefs();

  const mic = el('select', 'radio-select', null, { 'aria-label': 'Microphone' });
  const spk = el('select', 'radio-select', null, { 'aria-label': 'Speaker' });
  const notes = el('div', 'radio-setup-notes');
  const test = el('button', 'radio-small-btn', 'TEST', { type: 'button', title: 'Record a moment and play it back' });
  test.addEventListener('click', () => {
    test.disabled = true;
    Promise.resolve(engine.testMic()).catch(() => {}).then(() => { test.disabled = false; });
  });

  function fill(sel, list, saved) {
    sel.replaceChildren(el('option', null, 'default', { value: '' }), ...list.map(d => el('option', null, d.label || d.deviceId.slice(0, 12), { value: d.deviceId })));
    sel.value = resolveDevice(saved, list).deviceId || '';
  }
  const follower = followDevices(engine, ({ present, devices, notes: said }) => {
    fill(mic, present.inputs, devices.input);
    fill(spk, present.outputs, devices.output);
    notes.replaceChildren(...said.map(t => el('div', 'radio-note', t)));
  });
  const pick = (sel, list, key) => () => {
    const d = list().find(x => x.deviceId === sel.value);
    updateRadioPrefs(p => withDevices(p, { [key]: d ? { deviceId: d.deviceId, label: d.label } : null }));
    follower.apply();
  };
  mic.addEventListener('change', pick(mic, () => follower.present().inputs, 'input'));
  spk.addEventListener('change', pick(spk, () => follower.present().outputs, 'output'));

  const [inGain, inLbl] = slider('Input gain', prefs.inputGain, GAIN, v => updateRadioPrefs(p => withAudioOptions(p, { inputGain: v })));
  const [outGain, outLbl] = slider('Output gain', prefs.outputGain, GAIN, v => updateRadioPrefs(p => withAudioOptions(p, { outputGain: v })));

  // The PTT key keys the PTT target; the intercom PTT key only the intercom. One key is never both: the main key taking
  // the intercom's clears the intercom's (radio-prefs.js), the intercom key is refused the main one.
  const pttKey = buildPttKeyButton({
    current: () => getRadioPrefs().pttKey, title: 'Click, then press the PTT key',
    choose: (code) => { updateRadioPrefs(p => withPttKey(p, code)); return true; },
  });
  const icKey = buildPttKeyButton({
    current: () => getRadioPrefs().intercomPttKey, clearable: true, title: 'Click, then press the key that keys only the intercom',
    refusedText: 'That is the PTT key. Choose another for the intercom.',
    choose: (code) => {
      if (code && code === getRadioPrefs().pttKey) return false;
      updateRadioPrefs(p => withIntercomPttKey(p, code));
      return true;
    },
  });
  const offKeys = onRadioPrefsChanged(() => { pttKey.refresh(); icKey.refresh(); });

  const [maxTx, maxTxLbl] = slider('Max transmit', clampMaxTxSeconds(prefs.maxTxS ?? PTT_MAX_TX_DEFAULT_S), MAX_TX, v => updateRadioPrefs(p => withMaxTx(p, clampMaxTxSeconds(v))));
  const level = buildInputLevel(engine.onInputLevel);

  const globalPtt = buildGlobalPttSetup(settingRow);

  const sound = el('select', 'radio-select', null, { 'aria-label': 'TX sound set' });
  sound.append(...SOUND_SETS.map(s => el('option', null, s, { value: s })));
  sound.value = prefs.soundSet;
  sound.addEventListener('change', () => updateRadioPrefs(p => withAudioOptions(p, { soundSet: sound.value })));
  const noise = onOffButton({ read: () => getRadioPrefs().noise, set: on => updateRadioPrefs(p => withAudioOptions(p, { noise: on })), label: 'Background noise' });

  const heading = (text) => el('div', 'radio-setup-heading', text);
  root.append(
    heading('DEVICES'),
    settingRow('Microphone', mic, test),
    settingRow('Input gain', inGain, inLbl),
    settingRow('Input level', level.element),
    settingRow('Speaker', spk),
    settingRow('Output gain', outGain, outLbl),
    notes,
    heading('PUSH TO TALK'),
    settingRow('PTT key', ...pttKey.controls),
    settingRow('Intercom PTT', ...icKey.controls),
    icKey.note,
    globalPtt.element,
    settingRow('Max transmit', maxTx, maxTxLbl),
    heading('SOUND'),
    settingRow('TX sound', sound),
    settingRow('Background noise', noise.element),
  );

  return {
    element: root,
    dispose() {
      pttKey.dispose(); icKey.dispose(); offKeys();
      globalPtt.dispose(); level.dispose();
      follower.dispose();
    },
  };
}
