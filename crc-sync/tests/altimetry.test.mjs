import { test } from 'node:test';
import assert from 'node:assert/strict';

// docs/adr/0085, DES-SSOT rule 4 (D10): the indicated altitude needs the theater's transition altitude. With none
// known there is no indicated altitude: null, never a guess at a default.
const { indicatedAltFt } = await import('../src/altimetry.js');

const WX = { pressurePa: 101325, tempK: 288.15 };

test('indicatedAltFt with a null TA is null', () => {
  assert.equal(indicatedAltFt(3000, WX, null), null);
  assert.equal(indicatedAltFt(3000, WX, undefined), null);
});

test('indicatedAltFt with a TA is a number of feet', () => {
  const ft = indicatedAltFt(3000, WX, 18000);
  assert.ok(Number.isFinite(ft) && Math.abs(ft - 3000 / 0.3048) < 150, String(ft));
});
