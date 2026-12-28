import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The airspace probe for the flight wire (STATE-MODEL-PLAN-S4-ALERTS Task 17): from the bound track's view, the assigned
 * altitude and the entries; once per flight per second. */

const require = createRequire(import.meta.url);
const { createProbeView } = require('../src/flight-runtime/probe-view.js');

const inBox = (p) => p.lat >= 37.2 && p.lat <= 37.4 && p.lon >= 35.4 && p.lon <= 35.6;
const flight = (alt) => ({ id: 'f1', facts: { vertical: { state: 'ASSIGNED', values: { alt } }, lateral: { state: 'ROUTE', values: {} }, control: { values: { holder: 'AP' } } } });
const world = (alt = 150, relations = {}) => ({ flights: { f1: flight(alt) }, relations });
let calls = 0;
const lookupsFor = () => ({
  track: () => { calls += 1; return { lat: 37, lon: 35.5, courseDeg: 0, groundSpeedKt: 360, modeCFt: 9000 }; },
  airspace: (id) => ({ id, rule: 'BLOCK', hot: [{ lo: 100, hi: 250 }] }),
});
const areas = { all: () => [{ airspaceId: 'R2501' }], isInside: (id, p) => inBox(p) };

test('the assigned altitude, not the Mode C, is probed; an entry silences it; once per second', () => {
  let now = 0;
  const view = createProbeView({ areas, pointIndex: () => null, lookupsFor, clock: { now: () => now }, config: { lookAheadMin: 5 } });
  assert.equal(view.probeOf(world(), 'f1').airspace, 'R2501');
  assert.equal(view.probeOf(world(300), 'f1').airspace, 'R2501', 'the same second: the cached answer');
  now = 1000;
  assert.equal(view.probeOf(world(300), 'f1'), null, 'FL300 is above the block (250) by more than 1,000 ft');
  now = 2000;
  const entry = { r1: { kind: 'airspaceEntry', state: 'GRANTED', parties: [{ flightId: 'f1' }, { airspaceId: 'R2501' }] } };
  assert.equal(view.probeOf(world(150, entry), 'f1'), null, 'permission given');
  assert.ok(calls >= 3);
});

test('on the approach it is probed at the height it has come down to', () => {
  const view = createProbeView({ areas, pointIndex: () => null, lookupsFor, clock: { now: () => 0 }, config: { lookAheadMin: 5 } });
  const w = world(150);
  w.flights.f1.facts.lateral = { state: 'APPROACH_CLEARED', values: {} };
  assert.equal(view.probeOf(w, 'f1'), null, 'at 9,000 ft, below the block');
});
