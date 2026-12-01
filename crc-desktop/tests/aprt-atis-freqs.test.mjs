import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  atisFreqProblem, atisRecordHz, atisInUseElsewhere, atisInUseText, atisFrequencySetMessage, atisInputText,
  setAtisRecords, atisRecordOf, atisRecordsState, atisRecordsMark,
} from '../app/public/js/panels/aprt-atis-freqs.js';
import { freshGraph } from './helpers/fresh-graph.mjs';

// crc-sync docs/adr/0158 §5: the APRT panel's ATIS on its UHF frequency and an optional VHF one.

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

test('atisRecordHz: the UHF record, then the VHF one, without repeats', () => {
  setAtisRecords({ atis: { LTAG: { uhf: 251, vhf: 121.5 }, LTAF: { uhf: 305.275, vhf: 305.275 }, LTCC: { uhf: null, vhf: 118.025 } }, atisState: 'OK' });
  assert.deepEqual(atisRecordHz('LTAG'), [251000000, 121500000]);
  assert.deepEqual(atisRecordHz('LTAF'), [305275000], 'one record equal to the other: once');
  assert.deepEqual(atisRecordHz('LTCC'), [118025000]);
  assert.deepEqual(atisRecordHz('NONE'), []);
  setAtisRecords({});
});

test('atisInUseElsewhere: another owner on either frequency, never our own', () => {
  const active = [{ frequency: 121500000, ownerId: 'b' }, { frequency: 251000000, ownerId: 'me' }];
  assert.equal(atisInUseElsewhere(active, [251000000, 121500000], 'me'), 121500000);
  assert.equal(atisInUseElsewhere(active, [251000000], 'me'), null);
  assert.equal(atisInUseElsewhere([], [251000000], 'me'), null);
  assert.equal(atisInUseText(121500000), 'IN USE 121.500 (another client)');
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

test('the inputs show the records the apt-config message carries', () => {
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

test('the old aprtAtisFreq key is removed', async () => {
  localStorage.setItem('crc-desktop-settings', JSON.stringify({ aprtAtisFreq: { LTAG: '251.000' }, aprtAtisVhfFreq: { LTAG: '121.500' }, aprtAtisRwy: { LTAG: '05' } }));
  const settings = await freshGraph().import('settings.js');
  settings.loadSettings();
  assert.equal('aprtAtisFreq' in settings.settings, false);
  assert.equal('aprtAtisVhfFreq' in settings.settings, false);
  assert.deepEqual(settings.settings.aprtAtisRwy, { LTAG: '05' }, 'the runway stays a setting');
  settings.saveSettings();
  const saved = JSON.parse(localStorage.getItem('crc-desktop-settings'));
  assert.equal('aprtAtisFreq' in saved, false);
  assert.equal('aprtAtisVhfFreq' in saved, false);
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
