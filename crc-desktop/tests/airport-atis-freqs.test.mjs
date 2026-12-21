import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  atisFreqProblem, atisFrequencySetMessage, atisInputText, setAtisRecords, atisRecordOf, atisRecordsState, atisRecordsMark,
} from '../app/public/js/panels/airport/atis-freqs.js';
import { freshGraph } from './helpers/fresh-graph.mjs';

// crc-sync docs/adr/0158 §5, 0189: a field's ATIS on its UHF frequency and an optional VHF one, set in the airport panel.

test('atisFreqProblem: empty is fine, a value outside its band or not a number is wrong', () => {
  assert.equal(atisFreqProblem('', 'VHF'), null);
  assert.equal(atisFreqProblem('  ', 'UHF'), null);
  assert.equal(atisFreqProblem('121.500', 'VHF'), null);
  assert.equal(atisFreqProblem('118', 'VHF'), null);
  assert.equal(atisFreqProblem('136.975', 'VHF'), null);
  assert.equal(atisFreqProblem('251.000', 'UHF'), null);
  assert.match(atisFreqProblem('251.000', 'VHF'), /VHF band/);
  assert.match(atisFreqProblem('121.500', 'UHF'), /UHF band/);
  assert.match(atisFreqProblem('137.000', 'VHF'), /VHF band/);
  assert.match(atisFreqProblem('abc', 'VHF'), /Not a frequency/);
  assert.match(atisFreqProblem('1e2', 'VHF'), /Not a frequency/);
});

// ── the ATIS records (docs/wip/DES-SSOT-P05-FREQ.md §5.4): <ICAO>/ATIS and <ICAO>/ATIS-VHF in the SOT ───────────────

test('the ATIS inputs send aptAtisFrequencySet with null for empty VHF', () => {
  assert.deepEqual(atisFrequencySetMessage('LTAG', 'VHF', '  ', 'r1'), { type: 'aptAtisFrequencySet', icao: 'LTAG', band: 'VHF', mhz: null, requestId: 'r1' });
  assert.deepEqual(atisFrequencySetMessage('LTAG', 'VHF', '121.5', 'r2'), { type: 'aptAtisFrequencySet', icao: 'LTAG', band: 'VHF', mhz: 121.5, requestId: 'r2' });
  assert.deepEqual(atisFrequencySetMessage('LTAG', 'UHF', '251.000', 'r3'), { type: 'aptAtisFrequencySet', icao: 'LTAG', band: 'UHF', mhz: 251, requestId: 'r3' });
  assert.deepEqual(atisFrequencySetMessage('LTAG', 'UHF', '', 'r4').mhz, null);
  assert.equal(atisFrequencySetMessage('LTAG', 'VHF', '251.000', 'r5'), null, 'a value outside its band is not sent');
  assert.equal(atisFrequencySetMessage('LTAG', 'UHF', 'abc', 'r6'), null);
  assert.equal(atisFrequencySetMessage(null, 'UHF', '251', 'r7'), null, 'no ICAO: nothing to keep it under');
});

test('the inputs show the records the airport-state message carries', () => {
  setAtisRecords({ atis: { LTAG: { uhf: 251, vhf: null } }, atisState: 'OK' });
  assert.deepEqual(atisRecordOf('LTAG'), { uhf: 251, vhf: null });
  assert.deepEqual(atisRecordOf('LTAF'), { uhf: null, vhf: null });
  assert.equal(atisRecordsState(), 'OK');
  assert.equal(atisInputText(251), '251.000');
  assert.equal(atisInputText(null), '');
  setAtisRecords({});
  assert.equal(atisRecordsState(), 'NONE');
  assert.deepEqual(atisRecordOf('LTAG'), { uhf: null, vhf: null });
});

// The old APRT keys (crc-sync docs/adr/0189): the frequencies are the SOT's records, the runway the runway in use, the
// letter crc-sync's, the weather the mission's. A copy saved before is not kept.
const OLD_KEYS = ['aprtAtisFreq', 'aprtAtisVhfFreq', 'aprtAtisRwy', 'aprtAtisInfo', 'aprtManualWx'];

test('the old APRT settings are removed', async () => {
  localStorage.setItem('crc-desktop-settings', JSON.stringify({ aprtAtisFreq: { LTAG: '251.000' }, aprtAtisVhfFreq: { LTAG: '121.500' }, aprtAtisRwy: { LTAG: '05' }, aprtAtisInfo: { LTAG: 'C' }, aprtManualWx: { LTAG: { vis: '10' } } }));
  const settings = await freshGraph().import('settings.js');
  settings.loadSettings();
  for (const key of OLD_KEYS) assert.equal(key in settings.settings, false, key);
  settings.saveSettings();
  const saved = JSON.parse(localStorage.getItem('crc-desktop-settings'));
  for (const key of OLD_KEYS) assert.equal(key in saved, false, key);
  localStorage.removeItem('crc-desktop-settings');
});

test('atisRecordsMark: grey UNAVAILABLE with no answer, OLD keeps the values, none when OK', () => {
  setAtisRecords({ atis: {}, atisState: 'NONE' });
  assert.equal(atisRecordsMark().placeholder, 'UNAVAILABLE');
  setAtisRecords({ atis: { LTAG: { uhf: 251, vhf: null } }, atisState: 'OLD' });
  assert.equal(atisRecordsMark().placeholder, null);
  assert.match(atisRecordsMark().title, /OLD/);
  setAtisRecords({ atis: {}, atisState: 'OK' });
  assert.equal(atisRecordsMark(), null);
  setAtisRecords({});
});
