// The flights a PAR works (src/par/finals.js; docs/adr/0190, V26-PLAN-PAR §4.5): ACTIVE, airborne, an approach to a PAR
// end, and control held by, or agreed from or to, a PAR of that end's field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DIRECTORY, onFinal } from './helpers/par-kit.mjs';

const require = createRequire(import.meta.url);
const { workedFlights } = require('../src/par/finals.js');

const worked = (w) => Object.fromEntries([...workedFlights(w, DIRECTORY)].map(([end, list]) => [end, list]));
const agreed = (holder, position) => ['TRANSFER_AGREED', { holder, receiving: { position }, trigger: 'CHECK_IN' }];

test('held by the PAR on a PA approach to 05: worked on 05, by PAR', () => {
  assert.deepEqual(worked(onFinal(['HELD', { holder: 'PAR' }])), { 'LTAG/05': [{ flightId: 'f1', positionIds: ['PAR'] }] });
});

test('receiving from AP, and handing on to GC or back to AP: still the PAR\'s', () => {
  assert.deepEqual(worked(onFinal(agreed('AP', 'PAR')))['LTAG/05'], [{ flightId: 'f1', positionIds: ['PAR'] }]);
  assert.deepEqual(worked(onFinal(agreed('PAR', 'GC')))['LTAG/05'], [{ flightId: 'f1', positionIds: ['PAR'] }]);
  assert.deepEqual(worked(onFinal(agreed('PAR', 'AP'), { lateral: 'MISSED_APPROACH' }))['LTAG/05'], [{ flightId: 'f1', positionIds: ['PAR'] }]);
});

test('any approach type, and through the missed approach and the climb-out; to 23 it is 23\'s', () => {
  assert.ok(worked(onFinal(['HELD', { holder: 'PAR' }], { type: 'ILS' }))['LTAG/05']);
  assert.ok(worked(onFinal(['HELD', { holder: 'PAR' }], { lateral: 'CLIMB_OUT' }))['LTAG/05']);
  assert.deepEqual(Object.keys(worked(onFinal(['HELD', { holder: 'PAR' }], { end: 'LTAG/23' }))), ['LTAG/23']);
});

test('not the PAR\'s: held by AP alone, or by a PAR of another field (Konya\'s)', () => {
  assert.deepEqual(worked(onFinal(['HELD', { holder: 'AP' }])), {});
  assert.deepEqual(worked(onFinal(['HELD', { holder: 'KONYA_PAR' }])), {});
  assert.deepEqual(worked(onFinal(agreed('AP', 'KONYA_PAR'))), {});
});

test('on the ground, ENDED, or with no approach: not worked', () => {
  assert.deepEqual(worked(onFinal(['HELD', { holder: 'PAR' }], { surface: 'LANDED' })), {});
  const ended = onFinal(['HELD', { holder: 'PAR' }]);
  ended.flights.f1 = { ...ended.flights.f1, life: { state: 'ENDED', reason: 'JOINED', lead: 'f2' } };
  assert.deepEqual(worked(ended), {});
  const vectored = onFinal(['HELD', { holder: 'PAR' }]);
  vectored.flights.f1.facts.lateral = { state: 'VECTORED', values: { ...vectored.flights.f1.facts.lateral.values, approach: null, heading: 50 }, version: 1 };
  assert.deepEqual(worked(vectored), {});
});

test('a CLEARED_TO_LAND flight is still airborne and still worked', () => {
  assert.ok(worked(onFinal(['HELD', { holder: 'PAR' }], { surface: 'CLEARED_TO_LAND' }))['LTAG/05']);
});
