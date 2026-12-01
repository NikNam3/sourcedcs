import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { frequencyAnswer, SHIPPED } from './helpers/frequency-answer.mjs';

/* crc-sync's frequencies are the SOT's frequencies.all (docs/wip/DES-SSOT-P05-FREQ.md §5.1, §5.2): each answer becomes
 * the per-Facility rows and the overlay facility-config.js serves; with no answer there are none. */

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { createServiceFrequencies } = require('../src/efsp/service-frequencies.js');

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'service-frequencies-'));
const facilityConfig = () => createFacilityConfig({ env: { CRCSYNC_STATE_DIR: stateDir } });

function build({ sot = null, onChange = () => {} } = {}) {
  const fc = facilityConfig();
  return { fc, sf: createServiceFrequencies({ sot, facilityConfig: fc, onChange }) };
}

const ALL = { ...SHIPPED, 'LTAG/RAPCON': 289.4, 'LTAG/CD': 251.65, 'LTAA/CTR': 254.6, 'CVN-72/MRSHL': 264.4, 'LTAF/TWR': 122.1, 'LTAG/ATIS': 377.15 };

test('rows group by Facility in positionServices order', () => {
  const { sf } = build();
  sf.noteAnswer(frequencyAnswer(ALL));
  assert.equal(sf.state(), 'OK');
  const incirlik = sf.rowsFor('INCIRLIK');
  assert.deepEqual(incirlik.map(r => r.key), [
    'LTAG/GND', 'LTAG/TWR', 'LTAG/RAPCON', 'LTAG/CD', // positionServices order (PAR and OPS have no record)
    'LTAG/ATIS', 'LTAG/SFA-1', 'LTAG/SFA-2', 'LTAG/SFA-3', 'LTAG/SFA-4', 'LTAG/SFA-5', // then by key
  ]);
  const gnd = incirlik[0];
  assert.deepEqual(gnd, { facilityId: 'INCIRLIK', kind: 'SERVICE', key: 'LTAG/GND', owner: 'LTAG', service: 'GND', mhz: 275.8, setAt: '2026-12-01T12:00:00.000Z', setBy: 'test', positions: ['GC'], state: 'OK' });
  assert.deepEqual(incirlik.find(r => r.key === 'LTAG/ATIS').positions, [], 'a service no Position names has no Positions');
  assert.deepEqual(incirlik.find(r => r.key === 'LTAG/SFA-2'), { facilityId: 'INCIRLIK', kind: 'SFA', key: 'LTAG/SFA-2', owner: 'LTAG', service: 'SFA-2', mhz: 233.1, setAt: '2026-12-01T12:00:00.000Z', setBy: 'test', positions: [], rackId: 'freq-2', use: 'ROTATION', state: 'OK' });
  assert.deepEqual(sf.rowsFor('CENTER').map(r => [r.key, r.positions]), [['LTAA/CTR', ['CTR']]]);
  assert.deepEqual(sf.rowsFor('CARRIER').map(r => [r.key, r.positions]), [['CVN-72/MRSHL', ['CV_MARSHAL']]]);
  assert.deepEqual(sf.rowsFor('TACTICAL'), []);
  assert.deepEqual(sf.getAll().map(r => r.facilityId), [...Array(10).fill('INCIRLIK'), 'CENTER', 'CARRIER', null], 'Facility file order, OTHER last');
  assert.deepEqual(sf.recordOf('LTAA/CTR'), { mhz: 254.6, setAt: '2026-12-01T12:00:00.000Z', setBy: 'test' });
  assert.equal(sf.recordOf('LTAA/NONE'), null);
});

test('an owner no Facility lists is OTHER, facilityId null', () => {
  const { sf } = build();
  sf.noteAnswer(frequencyAnswer(ALL));
  assert.deepEqual(sf.rowsFor(null).map(r => [r.facilityId, r.key, r.kind, r.positions]), [[null, 'LTAF/TWR', 'SERVICE', []]]);
});

test('the overlay: a Position\'s frequencies are its services\' records, a key with no record left out', () => {
  const { fc, sf } = build();
  sf.noteAnswer(frequencyAnswer(ALL));
  const p = fc.getPositionFrequencies('INCIRLIK');
  assert.deepEqual(p, { GC: [{ label: 'GND', mhz: 275.8 }], LC: [{ label: 'TWR', mhz: 251 }], AP: [{ label: 'RAPCON', mhz: 289.4 }], CD: [{ label: 'CD', mhz: 251.65 }] });
  assert.deepEqual(fc.getPositionFrequencies('CENTER'), { CTR: [{ label: 'CTR', mhz: 254.6 }] });
});

test('LTAG/SFA-9 is a SPARE Rack freq-9', () => {
  const { fc, sf } = build();
  sf.noteAnswer(frequencyAnswer({ ...SHIPPED, 'LTAG/SFA-9': 239.1 }));
  const pool = fc.getSingleFrequencyApproach('INCIRLIK').pool;
  assert.deepEqual(pool.at(-1), { rackId: 'freq-9', mhz: 239.1, use: 'SPARE', key: 'LTAG/SFA-9' });
  assert.deepEqual(pool.map(r => r.rackId), ['freq-1', 'freq-2', 'freq-3', 'freq-4', 'freq-5', 'freq-9']);
  assert.equal(sf.rowsFor('INCIRLIK').find(r => r.key === 'LTAG/SFA-9').use, 'SPARE');
  assert.ok(fc.getBay('ap-sfa', 'INCIRLIK').rackIds.includes('freq-9'), 'the SFA Bay has the Rack');
});

test('a uses number with no record is a Rack with mhz null', () => {
  const { fc, sf } = build();
  const some = { ...SHIPPED };
  delete some['LTAG/SFA-3'];
  sf.noteAnswer(frequencyAnswer(some));
  const sfa = fc.getSingleFrequencyApproach('INCIRLIK');
  assert.equal(sfa.jurisdiction, 'AP');
  assert.deepEqual(sfa.pool.find(r => r.rackId === 'freq-3'), { rackId: 'freq-3', mhz: null, use: 'ROTATION', key: 'LTAG/SFA-3' });
  assert.deepEqual(sfa.pool.find(r => r.rackId === 'freq-1'), { rackId: 'freq-1', mhz: 232.1, use: 'INITIAL_CONTACT', key: 'LTAG/SFA-1' });
});

test('no answer: state NONE, no rows, getPositionFrequencies {}', () => {
  const { fc, sf } = build();
  assert.equal(sf.state(), 'NONE');
  assert.deepEqual(sf.getAll(), []);
  assert.deepEqual(sf.rowsFor('INCIRLIK'), []);
  assert.deepEqual(fc.getPositionFrequencies('INCIRLIK'), {});
  assert.deepEqual(fc.getSingleFrequencyApproach('INCIRLIK').pool.map(r => r.mhz), [null, null, null, null, null], 'the Racks stay, with no frequency');
  sf.noteAnswer({ state: 'NONE', reason: 'UNREACHABLE' });
  assert.equal(sf.state(), 'NONE');
  assert.deepEqual(sf.getAll(), []);
});

test('an OLD answer marks every row OLD', () => {
  const { fc, sf } = build();
  sf.noteAnswer(frequencyAnswer(ALL, { old: true }));
  assert.equal(sf.state(), 'OLD');
  assert.ok(sf.getAll().length > 0);
  assert.ok(sf.getAll().every(r => r.state === 'OLD'));
  assert.deepEqual(fc.getPositionFrequencies('INCIRLIK').GC, [{ label: 'GND', mhz: 275.8 }], 'the last values still serve');
});

test('a late answer calls onChange with every Facility that gained rows', async () => {
  const calls = [];
  let handlers = null;
  let answer = { state: 'NONE', reason: 'NO_VALUE' };
  const sot = {
    get: async (domain, item) => { assert.deepEqual([domain, item], ['frequencies', 'all']); return answer; },
    subscribe: (topics, h) => { assert.deepEqual(topics, ['frequencies.all']); handlers = h; return { close() {} }; },
  };
  const { fc, sf } = build({ sot, onChange: (ids) => calls.push(ids) });
  handlers.onState('live');
  await new Promise(r => setImmediate(r));
  assert.deepEqual(calls, [], 'a NONE answer before any other changes nothing');
  answer = frequencyAnswer(ALL);
  handlers.onChange({ op: 'put', id: 'LTAG/GND' });
  await new Promise(r => setImmediate(r));
  assert.equal(calls.length, 1);
  for (const id of ['INCIRLIK', 'CENTER', 'CARRIER', null]) assert.ok(calls[0].includes(id), `${id} gained rows`);
  assert.deepEqual(fc.getPositionFrequencies('INCIRLIK').GC, [{ label: 'GND', mhz: 275.8 }]);
  handlers.onResync();
  await new Promise(r => setImmediate(r));
  assert.equal(calls.length, 1, 'the same answer again is no change');
  answer = frequencyAnswer({ ...ALL, 'LTAA/CTR': 255.1 });
  handlers.onChange({ op: 'put', id: 'LTAA/CTR' });
  await new Promise(r => setImmediate(r));
  assert.deepEqual(calls[1], ['CENTER'], 'only the Facility whose rows differ');
  answer = frequencyAnswer({ ...ALL, 'LTAA/CTR': 255.1 }, { old: true });
  handlers.onState('down');
  await new Promise(r => setImmediate(r));
  assert.ok(calls[2].includes('TACTICAL'), 'a state change counts, also for a Facility with no rows');
  sf.stop();
});

test('in the EFSP, a late answer sends each changed Facility\'s delta and its Positions again (Review Focus 4)', async () => {
  const { createEfsp } = require('../src/efsp/index.js');
  const sent = [];
  const efsp = createEfsp({ env: { CRCSYNC_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'service-frequencies-efsp-')) }, onFrequencyFrames: (frames) => sent.push(...frames) });
  assert.deepEqual(efsp.positionStoreFor('INCIRLIK').frequenciesOf('GC'), [], 'no answer, no frequency');
  assert.equal(efsp.frequencyFrames().find(f => f.facilityId === 'INCIRLIK').state, 'NONE');
  efsp.serviceFrequencies.noteAnswer(frequencyAnswer(ALL));
  const delta = sent.find(f => f.type === 'efsp-frequency-delta' && f.facilityId === 'INCIRLIK');
  assert.equal(delta.state, 'OK');
  assert.equal(delta.frequencies[0].key, 'LTAG/GND');
  const positions = sent.find(f => f.type === 'efsp-board-delta' && f.facilityId === 'INCIRLIK').positions.updated;
  assert.deepEqual(positions.find(p => p.positionId === 'GC').frequencies, [{ label: 'GND', mhz: 275.8 }]);
  assert.ok(sent.some(f => f.type === 'efsp-frequency-delta' && f.facilityId === null), 'OTHER has its delta');
  assert.equal(sent.some(f => f.type === 'efsp-board-delta' && f.facilityId === null), false, 'OTHER has no Positions');
  const snap = efsp.snapshotFor();
  assert.equal(snap.frequencyState, 'OK');
  assert.ok(snap.frequencies.some(r => r.key === 'LTAF/TWR'), 'the snapshot carries every row, OTHER included');
});

test('every frequency op is refused until it goes to the SOT (Task 6 of the plan)', () => {
  const { createEfsp } = require('../src/efsp/index.js');
  const efsp = createEfsp({ env: { CRCSYNC_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'service-frequencies-op-')) } });
  const session = { controllerId: 'c-LC' };
  efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['LC'] });
  const { ack } = efsp.handleMessage(session, { version: 1, type: 'efsp-frequency-mutation', clientMutationId: 'f1', facilityId: 'INCIRLIK', actingPositionId: 'LC', op: { kind: 'SetFrequency', key: 'LTAG/TWR', mhz: 251.1 } });
  assert.deepEqual([ack.ok, ack.reason, ack.detail], [false, 'VALIDATION_ERROR', 'frequency ops move to the SOT (Task 6)']);
});
