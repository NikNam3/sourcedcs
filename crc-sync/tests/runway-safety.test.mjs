import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The runway safety logic's alerts (STATE-MODEL-PLAN-S4-ALERTS Task 12; ASDE-X): one test per case and per inhibit. The
 * occupancy is given directly: runway-occupancy.test.mjs proves the geometry. */

const require = createRequire(import.meta.url);
const { runwaySafety } = require('../src/alerts/runway-safety.js');

const LAYOUT = { fieldId: 'LTAN', runways: [{ id: '05/23', ends: [{ end: 'LTAN/05' }, { end: 'LTAN/23' }] }, { id: '18/36', ends: [{ end: 'LTAN/18' }, { end: 'LTAN/36' }] }],
  dependent: new Map([['05/23', new Set(['18/36'])], ['18/36', new Set(['05/23'])]]) };
const t = (trackId, over = {}) => ({ trackId, lat: 37, lon: 35.4, ...over });
const occ = ({ on = {}, arr = {}, twy = [] }) => ({
  onRunway: new Map(LAYOUT.runways.map(r => [r.id, on[r.id] ?? []])),
  arriving: new Map(LAYOUT.runways.map(r => [r.id, arr[r.id] ?? []])),
  taxiwayLandings: twy,
});
const run = (o, over = {}) => runwaySafety(LAYOUT, o, { statusOf: () => 'OPEN', callsignOf: (id) => id.toUpperCase(), excluded: new Set(), ...over })
  .map(a => [a.runway, a.callsigns.join(','), a.text, a.arrival]);

test('arrival to a closed runway', () => {
  assert.deepEqual(run(occ({ arr: { '05/23': [t('a', { end: 'LTAN/05' })] } }), { statusOf: (e) => (e === 'LTAN/05' ? 'CLOSED' : 'OPEN') }),
    [['05/23', 'A', '05 CLSD', true]]);
});

test('arrival to an occupied runway (an aircraft taxied onto it, or one still on it)', () => {
  assert.deepEqual(run(occ({ arr: { '05/23': [t('a', { end: 'LTAN/05' })] }, on: { '05/23': [t('x', { role: 'OCCUPANT' })] } })),
    [['05/23', 'A,X', '05 OCC', true]]);
});

test('two arrivals to converging runways', () => {
  assert.deepEqual(run(occ({ arr: { '05/23': [t('a', { end: 'LTAN/05' })], '18/36': [t('b', { end: 'LTAN/36' })] } })),
    [['05/23 18/36', 'A,B', 'ARR CONV', true]]);
});

test('an arrival converging with a departure', () => {
  assert.deepEqual(run(occ({ arr: { '05/23': [t('a', { end: 'LTAN/05' })] }, on: { '18/36': [t('d', { role: 'DEPARTING' })] } })),
    [['05/23 18/36', 'A,D', 'ARR DEP CONV', true]]);
});

test('a departure on a closed runway, and on an occupied one', () => {
  assert.deepEqual(run(occ({ on: { '05/23': [t('d', { role: 'DEPARTING', end: 'LTAN/23' })] } }), { statusOf: (e) => (e === 'LTAN/23' ? 'SUSPENDED_WORKS' : 'OPEN') }), [['05/23', 'D', 'DEP CLSD', false]]);
  assert.deepEqual(run(occ({ on: { '05/23': [t('d', { role: 'DEPARTING' }), t('x', { role: 'OCCUPANT' })] } })), [['05/23', 'D,X', 'DEP OCC', false]]);
});

test('a landing on a taxiway', () => {
  assert.deepEqual(run(occ({ twy: [t('l', { taxiway: 'A' })] })), [['TWY A', 'L', 'TWY LDG', true]]);
});

test('an occupant alone, or an occupied runway nobody uses, is no alert', () => {
  assert.deepEqual(run(occ({ on: { '05/23': [t('x', { role: 'OCCUPANT' }), t('y', { role: 'OCCUPANT' })] } })), []);
});

test('inhibits: an inhibited target and a formation member take no part', () => {
  const o = occ({ arr: { '05/23': [t('a', { end: 'LTAN/05' })] }, on: { '05/23': [t('x', { role: 'OCCUPANT' })] } });
  assert.deepEqual(run(o, { excluded: new Set(['x']) }), []);
  assert.deepEqual(run(o, { excluded: new Set(['a']) }), []);
});

test('ids are stable and the targets carry their positions', () => {
  const o = occ({ arr: { '05/23': [t('a', { end: 'LTAN/05' })] }, on: { '05/23': [t('x', { role: 'OCCUPANT' })] } });
  const [a] = runwaySafety(LAYOUT, o, { statusOf: () => 'OPEN', callsignOf: (id) => id, excluded: new Set() });
  assert.equal(a.id, 'RWY:LTAN:05/23:OCC:a|x');
  assert.deepEqual(a.targets, [{ trackId: 'a', lat: 37, lon: 35.4 }, { trackId: 'x', lat: 37, lon: 35.4 }]);
  assert.equal(a.field, 'LTAN');
});
