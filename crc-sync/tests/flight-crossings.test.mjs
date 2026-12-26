// The altitude to fly for the crossing restrictions ahead (src/flight/crossings.js; 4-5-7 c, d; AIM 4-4-10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { wantedAltFt, neededFtMin, isReachable, nmAlong } = require('../src/flight/crossings.js');
const { RATES } = require('../src/traffic/fly.js');

const at = (altFt, mode = 'AT') => ({ fix: 'X', altFt, mode });

test('the altitude to fly until the next crossing', () => {
  assert.equal(wantedAltFt(6000, [at(20000, 'AT_OR_ABOVE')]), 20000, 'not below it before the fix, 4-5-7 d');
  assert.equal(wantedAltFt(6000, [at(24000, 'AT_OR_BELOW'), at(20000, 'AT_OR_ABOVE')]), 20000, 'the later floor counts already');
  assert.equal(wantedAltFt(35000, [at(24000, 'AT_OR_BELOW')]), 24000);
  assert.equal(wantedAltFt(35000, [at(30000, 'AT_OR_BELOW'), at(24000)]), 24000);
  assert.equal(wantedAltFt(35000, [at(24000, 'AT_OR_ABOVE')]), 35000);
  assert.equal(wantedAltFt(35000, []), 35000);
});

test('how steeply it must go to make one', () => {
  assert.equal(neededFtMin(35000, at(24000), 40, 480), 2200);
  assert.equal(neededFtMin(24000, at(35000), 40, 480), 2200);
  assert.equal(neededFtMin(35000, at(24000, 'AT_OR_ABOVE'), 40, 480), 0, 'met already');
  assert.equal(neededFtMin(20000, at(24000, 'AT_OR_BELOW'), 40, 480), 0);
  assert.equal(neededFtMin(35000, at(24000), 0, 480), Infinity);
});

test('whether it can', () => {
  const can = (levelFt, crossing, nm) => isReachable(levelFt, crossing, nm, 480, RATES);
  assert.equal(can(35000, at(24000), 40), true, '5 minutes, 2,200 ft/min');
  assert.equal(can(35000, at(24000), 20), false, '2.5 minutes, 4,400 ft/min');
  assert.equal(can(20000, at(24000, 'AT_OR_BELOW'), 1), true);
  assert.equal(can(10000, at(20000), 48), true, '6 minutes at 2,000 ft/min');
  assert.equal(can(30000, at(38000), 48), false, 'a jet climbs slowly up there');
});

test('the way to a fix along the fixes before it', () => {
  const points = { A: { lat: 0, lon: 1 }, B: { lat: 1, lon: 1 } };
  const nm = nmAlong({ lat: 0, lon: 0 }, ['A', 'B'], 'B', (n) => points[n]);
  assert.ok(Math.abs(nm - 120) < 0.5, `${nm}`);
  assert.equal(nmAlong({ lat: 0, lon: 0 }, ['A'], 'B', (n) => points[n]), null, 'not ahead');
});
