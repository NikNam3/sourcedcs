// The PAR's two weather seams as wired at the v26-wx merge (V26-PLAN-PAR §4.9, docs/adr/0190).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parWindOf, inUseFrom } = require('../src/app/par-wiring.js');

test('the field wind: true and from, calm is 0 kt, no observation is null', () => {
  assert.deepEqual(parWindOf({ wind: { fromTrue: 230, speedKt: 12, calm: false } }), { fromTrueDeg: 230, speedKt: 12 });
  assert.deepEqual(parWindOf({ wind: { fromTrue: 230, speedKt: 2, calm: true } }), { fromTrueDeg: 230, speedKt: 0 });
  assert.equal(parWindOf(null), null);
});

test('an end is in use for the PAR when its runwayUse is ARRIVALS or BOTH; no place is null', () => {
  const world = (state) => ({ places: { 'LTAG/05': { facts: { runwayUse: { state, values: { approach: null } } } } } });
  assert.equal(inUseFrom(world('ARRIVALS'), 'LTAG/05'), true);
  assert.equal(inUseFrom(world('BOTH'), 'LTAG/05'), true);
  assert.equal(inUseFrom(world('DEPARTURES'), 'LTAG/05'), false);
  assert.equal(inUseFrom(world('NONE'), 'LTAG/05'), false);
  assert.equal(inUseFrom(world('BOTH'), 'LTAG/23'), null);
});
