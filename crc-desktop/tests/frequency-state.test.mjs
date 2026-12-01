/* The FREQUENCIES panel's model (frequency-state.js, crc-sync docs/adr/0131, 0171). Its channel check is held to the
 * SOT's by sot/tests/frequency-channel-parity.test.ts; the limits are still crc-sync's. The rows are the ones crc-sync
 * builds from an answer (tests/helpers/server-config.mjs serverFrequencyRows), so the row shape is the server's. */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as fs from '../app/public/js/panels/efsp/frequency-state.js';
import * as state from '../app/public/js/panels/efsp/efsp-state.js';
import { serverFrequencyRows } from './helpers/server-config.mjs';

const require = createRequire(import.meta.url);
const airspaceSchema = require(path.join(import.meta.dirname, '../../crc-sync/src/efsp/airspace-schema.js'));
const facilitySchema = require(path.join(import.meta.dirname, '../../crc-sync/src/efsp/facility-schema.js'));

const SERVER = serverFrequencyRows({ 'LTAG/SFA-9': 238.1, 'UGTB/ATIS': 270.1, 'LTAA/CTR': 300.1, 'LTAG/ATIS-VHF': 121.1, 'LTAG/CLR': 251.65 });
const ROWS = SERVER.rows;
const row = (key) => ROWS.find(r => r.key === key);

test('the limits are crc-sync\'s', () => {
  assert.equal(fs.FREQUENCY_LIMITS.min, airspaceSchema.MIN_FREQUENCY_MHZ);
  assert.equal(fs.FREQUENCY_LIMITS.max, airspaceSchema.MAX_FREQUENCY_MHZ);
  assert.equal(fs.FREQUENCY_LIMITS.sfaMin, facilitySchema.SFA_MIN_MHZ);
  assert.equal(fs.FREQUENCY_LIMITS.sfaMax, facilitySchema.SFA_MAX_MHZ);
});

test('the server\'s rows: a service row with its Positions, an SFA row with its Rack and use, OTHER with no Facility', () => {
  assert.deepEqual(row('LTAG/GND').positions, ['GC']);
  assert.equal(row('LTAG/SFA-9').kind, 'SFA');
  assert.equal(row('LTAG/SFA-9').use, 'SPARE');
  assert.equal(row('UGTB/ATIS').facilityId, null);
  assert.equal(fs.frequencyRowKey(row('LTAG/GND')), 'LTAG/GND');
  assert.equal(fs.frequencyRowName(row('LTAG/GND')), 'GND');
  assert.equal(fs.frequencyRowWho(row('LTAG/GND')), 'GC');
  assert.equal(fs.frequencyRowWho(row('LTAG/SFA-2')), 'freq-2 ROTATION');
  assert.equal(fs.frequencyRowWho(row('UGTB/ATIS')), '');
});

test('parseFrequencyInput', () => {
  const service = row('LTAG/GND');
  const sfa = row('LTAG/SFA-2');
  const accepts = { '275.8': true, '275.800': true, '275,8': true, '29.9': false, '400.025': false, '275.81': false, '118.005': true, '118.02': false, '251': true, abc: false, '': false, '1275.8': false };
  for (const [text, ok] of Object.entries(accepts)) assert.equal(!fs.parseFrequencyInput(text, service).error, ok, `service ${JSON.stringify(text)}`);
  const sfaAccepts = { '240.250': true, '226': true, '224.975': false, '399.975': true, '127.5': false, '240.26': false };
  for (const [text, ok] of Object.entries(sfaAccepts)) assert.equal(!fs.parseFrequencyInput(text, sfa, []).error, ok, `sfa ${text}`);
  const pool = ROWS.filter(r => r.kind === 'SFA');
  assert.match(fs.parseFrequencyInput('232.1', sfa, pool).error, /already freq-1/);
  assert.equal(fs.parseFrequencyInput('233.1', sfa, pool).mhz, 233.1, 'its own value is not taken');
  assert.deepEqual(fs.parseFrequencyInput(' 276,1 ', service), { mhz: 276.1 });
});

test('an ATIS row is read-only (APRT sets it): no SET, no REMOVE; every other row is set', () => {
  for (const key of ['UGTB/ATIS', 'LTAG/ATIS-VHF']) {
    assert.equal(fs.isAtisRow(row(key)), true, key);
    assert.equal(fs.isFrequencyEditable(row(key)), false, key);
    assert.equal(fs.isFrequencyRemovable(row(key)), false, key);
  }
  for (const key of ['LTAG/GND', 'LTAG/SFA-2', 'LTAG/CLR']) assert.equal(fs.isFrequencyEditable(row(key)), true, key);
});

test('the ops are the ones crc-sync takes: by key, no reset', () => {
  assert.deepEqual(fs.setFrequencyOp(row('LTAG/GND'), 276), { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 });
  assert.deepEqual(fs.setFrequencyOp(row('LTAG/SFA-2'), 241), { kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 241 });
  assert.deepEqual(fs.removeFrequencyOp(row('LTAG/SFA-9')), { kind: 'RemoveFrequency', key: 'LTAG/SFA-9' });
  assert.deepEqual(fs.addFrequencyOp({ owner: 'LTAG', service: 'CLR' }, 251.65), { kind: 'AddFrequency', key: 'LTAG/CLR', mhz: 251.65 });
  assert.deepEqual(fs.addFrequencyOp(null, 237.1), { kind: 'AddFrequency', sfa: true, mhz: 237.1 });
  assert.equal(fs.resetFrequencyOp, undefined);
  const family = require(path.join(import.meta.dirname, '../../crc-sync/src/efsp/wire/families/frequency.js'));
  for (const op of [fs.setFrequencyOp(row('LTAG/GND'), 1), fs.removeFrequencyOp(row('LTAG/GND')), fs.addFrequencyOp(null, 1)]) assert.ok(family.opKinds.includes(op.kind));
});

test('REMOVE: a service row no Position works, an SFA row only when SPARE', () => {
  assert.equal(fs.isFrequencyRemovable(row('LTAG/GND')), false, 'GC works it');
  assert.equal(fs.isFrequencyRemovable(row('LTAG/CLR')), true);
  assert.equal(fs.isFrequencyRemovable(row('LTAG/SFA-2')), false);
  assert.equal(fs.isFrequencyRemovable(row('LTAG/SFA-5')), true);
  assert.equal(fs.isFrequencyRemovable(row('LTAG/SFA-9')), true);
});

test('parseFrequencyService: the SOT\'s service rule, and a key already there', () => {
  for (const [text, ok] of Object.entries({ GND: true, clr: true, 'TWR-2': true, 'TWR 2': false, '': false, '   ': false, ABCDEFGHIJKL: true, ABCDEFGHIJKLM: false })) {
    assert.equal(!fs.parseFrequencyService(text).error, ok, JSON.stringify(text));
  }
  assert.deepEqual(fs.parseFrequencyService(' clr '), { service: 'CLR' });
  assert.match(fs.parseFrequencyService('gnd', ['GND']).error, /already/);
  for (const text of ['ATIS', 'atis-vhf']) assert.match(fs.parseFrequencyService(text).error, /APRT panel/, text);
});

test('the note: who and when, Zulu (the SOT stamps wall time)', () => {
  const r = { ...row('LTAG/GND'), setAt: '2026-10-17T14:32:00.000Z', setBy: 'Viper' };
  assert.equal(fs.frequencySetNote(r), 'Viper 1432Z');
  assert.equal(fs.isWallStamped, undefined);
  assert.equal(fs.frequencySetNote({ ...r, setAt: null, setBy: null }), '');
});

test('sections: Facility in file order, then owner; OTHER last', () => {
  const sections = fs.frequencySections(ROWS, SERVER.owners);
  assert.deepEqual(sections.map(s => s.facilityId), ['INCIRLIK', 'CENTER', null]);
  assert.deepEqual(sections[0].owners.map(o => o.owner), ['LTAG']);
  assert.ok(sections[0].owners[0].rows.some(r => r.key === 'LTAG/SFA-9'));
  assert.deepEqual(sections[2].owners.map(o => [o.owner, o.rows.map(r => r.key)]), [['UGTB', ['UGTB/ATIS']]]);
});

test('state: the snapshot\'s, then each delta\'s; a delta for OTHER (facilityId null) replaces OTHER\'s rows', () => {
  fs.replaceFrequencyRows(ROWS, { state: 'OK', owners: SERVER.owners });
  assert.equal(fs.getFrequencyState(), 'OK');
  assert.deepEqual(fs.getFrequencyOwners('INCIRLIK'), ['LTAG']);
  fs.applyFrequencyDelta({ facilityId: null, state: 'OLD', frequencies: [] });
  assert.equal(fs.getFrequencyState(), 'OLD');
  assert.deepEqual(fs.getFrequencyRows(null), []);
  assert.ok(fs.getFrequencyRows('INCIRLIK').length > 0, 'another Facility\'s rows stay');
  fs.applyFrequencyDelta({ state: 'OK', frequencies: [] }); // no facilityId at all: not a delta
  assert.equal(fs.getFrequencyState(), 'OLD');
  fs._resetFrequencyStateForTest();
  assert.equal(fs.getFrequencyState(), 'NONE');
});

test('a delta moves the Positions\' frequencies and keeps the SFA Bay in step: an added SPARE is a Rack, a removed one goes', () => {
  state._resetEfspStateForTest();
  const shipped = serverFrequencyRows();
  state.applyEfspSnapshot({
    facilities: ['INCIRLIK'],
    positions: [{ positionId: 'GC', facilityId: 'INCIRLIK', frequencies: [{ label: 'GND', mhz: 275.8 }] }],
    bays: [shipped.bays.find(b => b.view === 'sfa-freqs')],
    frequencies: shipped.rows, frequencyState: 'OK', frequencyOwnersByFacility: shipped.owners,
  });
  assert.deepEqual(state.getEfspBays()[0].rackIds, ['freq-1', 'freq-2', 'freq-3', 'freq-4', 'freq-5']);
  const added = serverFrequencyRows({ 'LTAG/SFA-9': 238.1, 'LTAG/GND': 275.925 });
  state.applyEfspFrequencyDelta({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', state: 'OK', frequencies: added.rows.filter(r => r.facilityId === 'INCIRLIK') });
  assert.deepEqual(state.getEfspPosition('GC').frequencies, [{ label: 'GND', mhz: 275.925 }]);
  const bay = state.getEfspBays()[0];
  assert.deepEqual(bay.rackIds, ['freq-1', 'freq-2', 'freq-3', 'freq-4', 'freq-5', 'freq-9']);
  assert.deepEqual(bay.sfaPool.find(p => p.rackId === 'freq-9'), { rackId: 'freq-9', mhz: 238.1, use: 'SPARE', key: 'LTAG/SFA-9' });
  // The server's descriptor for the same answer says the same.
  const server = added.bays.find(b => b.view === 'sfa-freqs');
  assert.deepEqual(bay.rackIds, server.rackIds);
  assert.deepEqual(bay.sfaPool, server.sfaPool);
  // freq-9 removed, and freq-5 (a file Rack, SPARE) too: freq-9 goes, freq-5 stays with no frequency.
  const removed = serverFrequencyRows().rows.filter(r => r.facilityId === 'INCIRLIK' && r.key !== 'LTAG/SFA-5');
  state.applyEfspFrequencyDelta({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', state: 'OK', frequencies: removed });
  assert.deepEqual(state.getEfspBays()[0].rackIds, ['freq-1', 'freq-2', 'freq-3', 'freq-4', 'freq-5']);
  assert.equal(state.getEfspBays()[0].sfaPool.find(p => p.rackId === 'freq-5').mhz, null);
  // No answer: every Rack stays, with no frequency; no Position has one.
  state.applyEfspFrequencyDelta({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', state: 'NONE', frequencies: [] });
  assert.deepEqual(state.getEfspBays()[0].sfaPool.map(p => p.mhz), [null, null, null, null, null]);
  assert.deepEqual(state.getEfspPosition('GC').frequencies, []);
  state._resetEfspStateForTest();
  assert.deepEqual(fs.getFrequencyRows(), []);
});
