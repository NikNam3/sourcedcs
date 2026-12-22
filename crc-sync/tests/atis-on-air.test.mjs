// When a field's ATIS is on the air (V26-PLAN-4A step 6, ADR 0189): its ATIS frequency record, the weather at the field
// known (wind magnetic, sky resolved), and a runway in use, whether or not anybody works the field (the human, 2026-12-21).
// The first missing one is the reason it is off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { offAirReason } = require('../src/atis/on-air.js');

const OBS = { wind: { calm: false, fromMagnetic: 265 }, sky: { state: 'OK' } };
const ON = { hasFrequency: true, observation: OBS, weatherReason: 'OK', hasMissionTime: true, ends: [{ end: 'LTAG/23', use: 'BOTH', approach: null }] };

test('everything there: on the air', () => {
  assert.equal(offAirReason(ON), null);
  assert.equal(offAirReason({ ...ON, observation: { ...OBS, wind: { calm: true, fromMagnetic: null } } }), null);
});

test('nobody working the field is no reason: there is no staffing input at all', () => {
  assert.equal(offAirReason({ ...ON, staffed: false }), null);
});

test('the first missing input is the reason', () => {
  assert.equal(offAirReason({ ...ON, hasFrequency: false }), 'NO_FREQUENCY');
  assert.equal(offAirReason({ ...ON, observation: null, weatherReason: 'OTHER_MISSION' }), 'OTHER_MISSION');
  assert.equal(offAirReason({ ...ON, observation: null, weatherReason: 'OK' }), 'NOT_IN_MISSION');
  assert.equal(offAirReason({ ...ON, hasMissionTime: false }), 'NO_MISSION_TIME');
  assert.equal(offAirReason({ ...ON, observation: { ...OBS, wind: { calm: false, fromMagnetic: null } } }), 'NO_VARIATION');
  assert.equal(offAirReason({ ...ON, observation: { ...OBS, sky: { state: 'UNKNOWN', reason: 'NO_PRESET_RECORD' } } }), 'NO_PRESET_RECORD');
  assert.equal(offAirReason({ ...ON, ends: [] }), 'NO_RUNWAY_IN_USE');
});
