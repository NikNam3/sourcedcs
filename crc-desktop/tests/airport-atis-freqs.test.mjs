import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { atisFrequencyText, setAtisRecords } from '../app/public/js/panels/airport/atis-freqs.js';
import { freshGraph } from './helpers/fresh-graph.mjs';

// crc-sync docs/adr/0158 §5, 0189: a field's ATIS on its UHF frequency and an optional VHF one, shown in the airport panel, set in FREQUENCIES.

test('the airport panel says the records the airport-state message carries, and what is wrong with the answer', () => {
  setAtisRecords({ atis: { LTAG: { uhf: 251, vhf: 121.5 }, LTAN: { uhf: 270.1, vhf: null } }, atisState: 'OK' });
  assert.deepEqual(['LTAG', 'LTAN', 'LTAF'].map(atisFrequencyText), ['251.000 / 121.500', '270.100', '']);
  setAtisRecords({ atis: { LTAG: { uhf: 251, vhf: null } }, atisState: 'OLD' });
  assert.deepEqual(['LTAG', 'LTAF'].map(atisFrequencyText), ['251.000 OLD', '']);
  setAtisRecords({});
  assert.equal(atisFrequencyText('LTAG'), 'FREQ UNAVAILABLE');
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
