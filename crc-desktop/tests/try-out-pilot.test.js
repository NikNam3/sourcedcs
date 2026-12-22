'use strict';

/* The try-out's pilots (e2e/tools/try-out/): they do what the strip says, nothing else. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { step } = require('../e2e/tools/try-out/pilot');
const { ends, ramp, FIELD_FT } = require('../e2e/tools/try-out/field');
const { to } = require('../e2e/tools/try-out/geo');

const E05 = 'LTAG/05';
const parked = () => ({ stand: 0, ...ramp(0), altFt: FIELD_FT, hdg: 0, kt: 0 });
const surface = (state, values = {}) => ({ surface: { state, values: { runwayEnd: null, holdShort: [], ...values } } });
const fly = (ac, facts, seconds) => { for (let i = 0; i < seconds; i++) step(ac, facts, {}, 1); };
const offRunway = (ac) => to(ac, ends[E05].threshold).nm;

test('a departure waits for each word: taxi, hold short, takeoff, altitude, heading', () => {
  const ac = parked();
  const at = { lat: ac.lat, lon: ac.lon };
  fly(ac, null, 60);
  assert.deepEqual({ lat: ac.lat, lon: ac.lon }, at, 'no strip: it stays parked');
  fly(ac, surface('TAXIING', { holdShort: [E05] }), 600);
  assert.ok(Math.abs(offRunway(ac) - 0.1) < 0.02, 'short of the runway');
  fly(ac, surface('CLEARED_FOR_TAKEOFF', { runwayEnd: E05 }), 90);
  assert.ok(ac.altFt > FIELD_FT + 50);
  fly(ac, { ...surface('AIRBORNE'), vertical: { values: { alt: 120 } }, lateral: { state: 'VECTORED', values: { heading: 355 } } }, 300);
  assert.equal(ac.altFt, 12000);
  assert.ok(Math.abs(ac.hdg) < 1, 'magnetic 355 is true 0 there');
});

test('an arrival lands when cleared and goes around when not', () => {
  for (const cleared of [true, false]) {
    const ac = { stand: 0, lat: 36.9, lon: 35.2, altFt: 3000, hdg: 50, kt: 250 };
    const facts = { ...surface(cleared ? 'CLEARED_TO_LAND' : 'AIRBORNE', { runwayEnd: cleared ? E05 : null }),
      lateral: { version: 4, state: 'APPROACH_CLEARED', values: { approach: { runwayEnd: E05 } } } };
    fly(ac, facts, 480);
    if (cleared) { assert.equal(ac.altFt, FIELD_FT); assert.ok(ac.kt < 40); assert.ok(offRunway(ac) < 3); }
    else assert.equal(ac.altFt, 2500);
  }
});
