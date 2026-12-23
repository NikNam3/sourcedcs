import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { msl, fl, agl, AREAS } from './helpers/airspaces.mjs';
const require = createRequire(import.meta.url);
const { limitFt, inBand, bandFt, bandsMeet, bandText, readBlock } = require('../src/airspace/limits.js');
const { isBookable, isAlwaysHot, entryRule } = require('../src/airspace/kinds.js');

test('a limit in feet: MSL, hundreds of feet for FL, the ground under an AGL one, open for none', () => {
  assert.equal(limitFt(msl(5000), { openFt: 0 }), 5000);
  assert.equal(limitFt(fl(180), { openFt: 0 }), 18000);
  assert.equal(limitFt(agl(500), { openFt: 0, groundFt: 900 }), 1400);
  assert.equal(limitFt(agl(500), { openFt: 0 }), 500, 'unknown ground is sea level (ADR 0118)');
  assert.equal(limitFt(null, { openFt: Infinity }), Infinity);
});

test('a band holds its edges', () => {
  assert.equal(inBand(1500, { floor: agl(500), ceiling: msl(5000) }, 900), true);
  assert.equal(inBand(1300, { floor: agl(500), ceiling: msl(5000) }, 900), false);
  assert.equal(inBand(5000, { floor: null, ceiling: msl(5000) }, 0), true);
  assert.equal(inBand(5001, { floor: null, ceiling: msl(5000) }, 0), false);
  assert.equal(inBand(-200, { floor: null, ceiling: msl(5000) }, 0), true, 'the surface may lie below sea level');
  assert.equal(inBand(60000, { floor: null, ceiling: null }, 0), true);
  assert.equal(inBand(undefined, { floor: null, ceiling: null }, 0), false, 'no altitude is in no band');
});

test('two bands compare as the SOT compares them: a shared edge meets, AGL is the surface and unlimited', () => {
  assert.equal(bandsMeet({ floor: msl(5000), ceiling: msl(15000) }, { floor: fl(150), ceiling: fl(250) }), true);
  assert.equal(bandsMeet({ floor: msl(5000), ceiling: msl(15000) }, { floor: msl(16000), ceiling: null }), false);
  assert.deepEqual(bandFt({ floor: agl(500), ceiling: agl(1500) }), { lo: 0, hi: Infinity });
  assert.deepEqual(bandFt({ floor: null, ceiling: null }), { lo: 0, hi: Infinity });
});

test('a band as text', () => {
  for (const [floor, ceiling, want] of [[msl(5000), msl(15000), '5000–15000'], [null, fl(120), 'GND–FL120'], [fl(300), fl(450), 'FL300–FL450'],
    [agl(500), msl(5000), '500 AGL–5000'], [null, null, 'GND–UNL'], [fl(50), fl(95), 'FL050–FL095']]) assert.equal(bandText({ floor, ceiling }), want);
});

test('a typed block: hundreds of feet or feet, a flight level from the transition altitude up', () => {
  for (const [text, want] of [['090B180', [msl(9000), fl(180)]], ['050 150', [msl(5000), fl(150)]], ['5000-FL150', [msl(5000), fl(150)]],
    ['5000–15000', [msl(5000), fl(150)]], ['GND-050', [null, msl(5000)]], ['sfc 050', [null, msl(5000)]], ['300–UNL', [fl(300), null]],
    [' 050b100 ', [msl(5000), fl(100)]]]) assert.deepEqual(readBlock(text, 10000), { floor: want[0], ceiling: want[1] }, text);
  assert.deepEqual(readBlock('090B180', null), { floor: msl(9000), ceiling: msl(18000) }, 'no theater fact: feet');
});

test('what is no block is refused', () => {
  for (const text of ['150B050', '050B050', '050', '', 'UNL-GND', 'GND', '050 100 150', 'ABC-100', '50-100']) {
    assert.deepEqual(readBlock(text, 10000), { refusal: 'BAD_BLOCK', detail: `not a block: ${text.trim().toUpperCase()}` }, text);
  }
});

test('what each kind of airspace means (DES-AIRSPACE.md §3.1, §3.3)', () => {
  const want = { MOAE: [true, false, 'BLOCK'], MOAN: [true, false, 'BLOCK'], 'W-12': [true, false, 'BLOCK'], 'R-101': [true, false, 'BLOCK'], BULL: [true, false, 'BLOCK'],
    'P-7': [false, true, 'PROHIBITED'], 'A-211': [false, false, { none: 'alert area' }], 'LTAN-B': [false, false, 'CLASS_B'],
    'LTAG-CZ': [false, false, { none: 'class D: the call is enough' }], 'LTAG-RAPCON': [false, false, { none: 'no class' }],
    'SYRIA-CENTER': [false, false, { none: 'no class' }], 'IR-107': [false, false, 'IR'] };
  for (const a of AREAS) assert.deepEqual([isBookable(a), isAlwaysHot(a), entryRule(a)], want[a.airspaceId], a.airspaceId);
  for (const type of ['RESTRICTED', 'DANGER']) {
    const a = { kind: 'AREA', type };
    assert.deepEqual([isBookable(a), isAlwaysHot(a), entryRule(a)], [true, false, 'BLOCK'], type);
    assert.deepEqual([isBookable({ ...a, permanent: true }), isAlwaysHot({ ...a, permanent: true }), entryRule({ ...a, permanent: true })], [false, true, 'PROHIBITED'], `${type} at all times`);
  }
  const rule = (kind, over) => entryRule({ kind, ...over });
  assert.deepEqual(rule('AREA', { type: 'CFA' }), { none: 'firing area' });
  assert.deepEqual(rule('AREA', { type: 'NSA' }), { none: 'national security area' });
  for (const type of ['VR', 'SR', 'LLTR']) assert.deepEqual(rule('ROUTE', { type }), { none: `${type} route` });
  assert.deepEqual(rule('JURISDICTION', { airspaceClass: 'C' }), { none: 'class C: the call is enough' });
  for (const c of ['A', 'E', 'G']) assert.deepEqual(rule('JURISDICTION', { airspaceClass: c }), { none: `class ${c}` });
});
