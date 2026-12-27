// Due regard (JO 7110.65 1-2-1; state page machine U; design §8): the pilot keeps his own distance, nobody separates him.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { computeSeparation } = require('../src/flight/facts/separation.js');
const { createInhibits } = require('../src/alerts/inhibits.js');
const { noteOf } = require('../src/flight-runtime/wire/entry-notes.js');

const DEP = 'CV_DEP';
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
function setUp(coast) {
  const k = shipKit();
  k.lookups.track = () => ({ airborne: true, altFt: 9000, lat: 35, lon: 33 });
  k.lookups.coastNm = (lat, lon) => { assert.deepEqual([lat, lon], [35, 33]); return coast; };
  const f = k.fly('DAGGER11');
  ok(k.asFlight(DEP, f, 'control', 'take'));
  return { k, f, regime: () => computeSeparation(k.world().flights[f], k.world(), k.lookups) };
}

test('refused over land and within 12 NM of a coast', () => {
  for (const coast of [0, 11.9]) { const { k, f } = setUp(coast); assert.equal(k.type(DEP, f, 'DUE').refusal, 'NEAR_COAST'); }
  const { k, f } = setUp(12);
  ok(k.type(DEP, f, 'DUE'));
});

test('nobody separates him then, and no conflict alert counts him; X DUE takes it back', () => {
  const { k, f, regime } = setUp(30);
  const g = k.fly('HAWK1');
  const isInhibited = () => createInhibits({ world: k.world }).inhibitedPair(g, f);
  assert.deepEqual([regime().regime, isInhibited()], ['ATC', false]);
  ok(k.type(DEP, f, 'DUE'));
  assert.deepEqual([regime(), isInhibited(), k.fact(f, 'dueRegard').values.since], [{ regime: 'DUE_REGARD', responsible: null, outside: null }, true, 0]);
  assert.equal(k.type(DEP, f, 'DUE').refusal, 'BAD_TRANSITION');
  ok(k.type(DEP, f, 'X DUE'));
  assert.deepEqual([regime().regime, isInhibited()], ['ATC', false]);
});

test('no distance known: allowed, and the answer says so', () => {
  const { k, f } = setUp(null);
  assert.equal(noteOf(k.world(), ok(k.type(DEP, f, 'DUE')).item), 'distance to the coast unknown');
  const far = setUp(30);
  assert.equal(noteOf(far.k.world(), ok(far.k.type(DEP, far.f, 'DUE')).item), null);
});

test('no track: not known either', () => {
  const { k, f } = setUp(30);
  k.lookups.track = () => null;
  assert.ok(noteOf(k.world(), ok(k.type(DEP, f, 'DUE')).item));
});

test('radar service ends with it; a new clearance ends it, but only with radar contact', () => {
  const { k, f } = setUp(30);
  ok(k.type(DEP, f, 'RC'));
  ok(k.type(DEP, f, 'DUE'));
  assert.equal(k.fact(f, 'radarId').state, 'TERMINATED');
  ok(k.type(DEP, f, '150'));
  assert.equal(k.fact(f, 'dueRegard').state, 'DUE_REGARD');
  ok(k.type(DEP, f, 'RC'));
  assert.equal(k.fact(f, 'dueRegard').state, 'DUE_REGARD');
  ok(k.type(DEP, f, '170'));
  assert.equal(k.fact(f, 'dueRegard').state, 'WITH_ATC');
});

test('only who has him records it', () => {
  const { k, f } = setUp(30);
  assert.equal(k.type('CV_MARSHAL', f, 'DUE').refusal, 'NOT_WRITER');
});

test('not on the ground, and over with the landing', () => {
  const { k, f } = setUp(30);
  const g = k.fly('HAWK1', { airborne: false });
  ok(k.asFlight(DEP, g, 'control', 'take'));
  assert.equal(k.type(DEP, g, 'DUE').refusal, 'BAD_TRANSITION');
  ok(k.type(DEP, f, 'DUE'));
  ok(k.event(f, 'surface', 'landed', { landingType: 'FULL_STOP' }));
  assert.equal(k.fact(f, 'dueRegard').state, 'WITH_ATC');
});
