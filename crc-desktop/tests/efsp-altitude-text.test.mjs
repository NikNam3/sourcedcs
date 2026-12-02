// The Strip's altitude block text (altitude-text.js, human 2026-12-02): FL160-FL180 is written 160B180, and crc-sync reads
// that text back as the same block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { stripAltitudeText, typedAltitudeText } from '../app/public/js/panels/efsp/altitude-text.js';

const require = createRequire(import.meta.url);
const { parseAltitude } = require('../../crc-sync/src/efsp/altitude-band.js');

test('a block is written in hundreds of feet joined by B', () => {
  assert.equal(stripAltitudeText('FL160-FL180'), '160B180');
  assert.equal(stripAltitudeText('5000-8000'), '050B080');
  assert.equal(stripAltitudeText('8000-FL240'), '080B240');
});

test('anything that is not a whole-hundreds block is shown as stored', () => {
  for (const t of ['FL160', '5000', '<080', '>FL240', '4550-8000', '', 'VFR']) assert.equal(stripAltitudeText(t), t);
  assert.equal(stripAltitudeText(null), null);
});

test('crc-sync reads the strip text back as the same block', () => {
  for (const t of ['FL160-FL180', '5000-8000', '8000-FL240']) assert.deepEqual(parseAltitude(stripAltitudeText(t)), parseAltitude(t), t);
});

test('while typing, only a complete flight-level block is shortened', () => {
  assert.equal(typedAltitudeText('FL160-FL180'), '160B180');
  assert.equal(typedAltitudeText('fl160-fl180'), '160B180');
  for (const t of ['FL160-FL18', 'FL160-FL1', 'FL160-', '5000-800', '5000-8000', 'FL160']) assert.equal(typedAltitudeText(t), t, t);
});
