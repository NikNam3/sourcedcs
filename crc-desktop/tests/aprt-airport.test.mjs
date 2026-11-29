import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APRT_SAVED_INPUT_IDS, applyAprtEditable, aprtKeyOf, reselectAirports, reselectByName } from '../app/public/js/panels/aprt-airport.js';
import * as view from '../app/public/js/view-state.js';

// crc-sync can send the mission data before the SOT names the theater, with every airport's `icao` null, and a second
// message with the ICAOs. The APRT panel keys its saved fields on the ICAO only: never on the name, no fallback key.

const before = [{ name: 'Incirlik', icao: null, lat: 37, lon: 35.4 }, { name: 'Adana', icao: null, lat: 37, lon: 35.3 }];
const after = [{ name: 'Incirlik', icao: 'LTAG', lat: 37, lon: 35.4 }, { name: 'Adana', icao: 'LTAF', lat: 37, lon: 35.3 }];

test('the key is the ICAO, and null while there is none (never the name)', () => {
  assert.equal(aprtKeyOf(after[0]), 'LTAG');
  assert.equal(aprtKeyOf(before[0]), null);
  assert.equal(aprtKeyOf(null), null);
});

test('reselectByName finds the same airport in the new list, with its ICAO; the old object when it is not there', () => {
  assert.equal(reselectByName(before[0], after), after[0]);
  const gone = { name: 'Nowhere', icao: null };
  assert.equal(reselectByName(gone, after), gone);
  assert.equal(reselectByName(null, after), null);
});

test('new mission data: the APRT and topbar airports pick up the ICAO', () => {
  view._setAprtSelectedApt(before[0]);
  view._setSelectedApt(before[1]);
  try {
    assert.equal(reselectAirports(after), true);
    assert.equal(view._aprtSelectedApt, after[0]);
    assert.equal(view.selectedApt, after[1]);
    assert.equal(reselectAirports(after), false, 'the same list again changes nothing');
  } finally { view._setAprtSelectedApt(null); view._setSelectedApt(null); }
});

test('the saved inputs are read-only while the airport has no ICAO, editable once it has', () => {
  const els = new Map(APRT_SAVED_INPUT_IDS.map(id => [id, { disabled: false }]));
  const doc = { getElementById: (id) => els.get(id) || null };
  applyAprtEditable(before[0], doc);
  assert.ok([...els.values()].every(e => e.disabled === true));
  applyAprtEditable(after[0], doc);
  assert.ok([...els.values()].every(e => e.disabled === false));
});

test('aprt-panel.js keys nothing on the airport name', () => {
  const src = fs.readFileSync(new URL('../app/public/js/panels/aprt-panel.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /_aprtSelectedApt\.icao \|\| _aprtSelectedApt\.name/);
  assert.doesNotMatch(src, /const key\s*=\s*(apt|a)\.icao \|\| \1\.name/);
  for (const line of src.split('\n').filter(l => l.includes("type: 'aptConfigSet'"))) assert.match(line, /key(: k)?\b/, line);
});
