/* The FREQUENCIES panel's model (frequency-state.js, crc-sync docs/adr/0131). Its channel check is held to the SOT's by
 * sot/tests/frequency-channel-parity.test.ts (docs/adr/0171); the limits are still crc-sync's. */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as fs from '../app/public/js/panels/efsp/frequency-state.js';
import * as state from '../app/public/js/panels/efsp/efsp-state.js';

const require = createRequire(import.meta.url);
const airspaceSchema = require(path.join(import.meta.dirname, '../../crc-sync/src/efsp/airspace-schema.js'));
const facilitySchema = require(path.join(import.meta.dirname, '../../crc-sync/src/efsp/facility-schema.js'));

const ROWS = [
  { facilityId: 'INCIRLIK', kind: 'POSITION', positionId: 'GC', label: 'GND', mhz: 275.925, defaultMhz: 275.8, setAt: Date.UTC(2026, 9, 17, 14, 32), setBy: 'Viper' },
  { facilityId: 'INCIRLIK', kind: 'POSITION', positionId: 'LC', label: 'TWR', mhz: 251, defaultMhz: 251, setAt: null, setBy: null },
  { facilityId: 'INCIRLIK', kind: 'SFA', rackId: 'freq-1', use: 'INITIAL_CONTACT', mhz: 232.1, defaultMhz: 232.1, setAt: null, setBy: null },
  { facilityId: 'INCIRLIK', kind: 'SFA', rackId: 'freq-2', use: 'ROTATION', mhz: 240.25, defaultMhz: 233.1, setAt: 1, setBy: 'Viper' },
];

test('the limits are crc-sync\'s', () => {
  assert.equal(fs.FREQUENCY_LIMITS.min, airspaceSchema.MIN_FREQUENCY_MHZ);
  assert.equal(fs.FREQUENCY_LIMITS.max, airspaceSchema.MAX_FREQUENCY_MHZ);
  assert.equal(fs.FREQUENCY_LIMITS.sfaMin, facilitySchema.SFA_MIN_MHZ);
  assert.equal(fs.FREQUENCY_LIMITS.sfaMax, facilitySchema.SFA_MAX_MHZ);
});

test('parseFrequencyInput', () => {
  const position = ROWS[0];
  const sfa = ROWS[3];
  const accepts = { '275.8': true, '275.800': true, '275,8': true, '29.9': false, '400.025': false, '275.81': false, '118.005': true, '118.02': false, '251': true, abc: false, '': false, '1275.8': false };
  for (const [text, ok] of Object.entries(accepts)) assert.equal(!fs.parseFrequencyInput(text, position).error, ok, `position ${JSON.stringify(text)}`);
  const sfaAccepts = { '240.250': true, '226': true, '224.975': false, '399.975': true, '127.5': false, '240.26': false };
  for (const [text, ok] of Object.entries(sfaAccepts)) assert.equal(!fs.parseFrequencyInput(text, sfa, []).error, ok, `sfa ${text}`);
  assert.match(fs.parseFrequencyInput('232.1', sfa, ROWS.filter(r => r.kind === 'SFA')).error, /already freq-1/);
  assert.deepEqual(fs.parseFrequencyInput(' 276,1 ', position), { mhz: 276.1 });
});

test('the ops are the ones crc-sync takes', () => {
  assert.deepEqual(fs.setFrequencyOp(ROWS[0], 276), { kind: 'SetFrequency', positionId: 'GC', label: 'GND', mhz: 276 });
  assert.deepEqual(fs.setFrequencyOp(ROWS[3], 241), { kind: 'SetFrequency', rackId: 'freq-2', mhz: 241 });
  assert.deepEqual(fs.resetFrequencyOp(ROWS[0]), { kind: 'ResetFrequency', positionId: 'GC', label: 'GND' });
  assert.deepEqual(fs.resetFrequencyOp(ROWS[3]), { kind: 'ResetFrequency', rackId: 'freq-2' });
});

test('sections group by Facility and Position, the SFA pool last; a set row carries its note', () => {
  const sections = fs.frequencySections(ROWS);
  assert.equal(sections.length, 1);
  assert.deepEqual(sections[0].positions.map(p => [p.positionId, p.rows.map(r => r.label)]), [['GC', ['GND']], ['LC', ['TWR']]]);
  assert.deepEqual(sections[0].sfa.map(r => fs.frequencyRowName(r)), ['freq-1 INITIAL CONTACT', 'freq-2 ROTATION']);
  assert.equal(fs.isFrequencySet(ROWS[0]), true);
  assert.equal(fs.isFrequencySet(ROWS[1]), false);
  assert.equal(fs.frequencySetNote(ROWS[0]), 'default 275.800 · Viper 1432Z');
  assert.equal(fs.frequencySetNote(ROWS[1]), '');
  assert.equal(fs.frequencyRowKey(ROWS[3]), 'INCIRLIK/SFA/freq-2');
});

test('a delta replaces one Facility\'s rows and moves the Positions\' frequencies and the SFA Bay\'s pool', () => {
  state._resetEfspStateForTest();
  state.applyEfspSnapshot({
    facilities: ['INCIRLIK'],
    positions: [{ positionId: 'GC', facilityId: 'INCIRLIK', frequencies: [{ label: 'GND', mhz: 275.8 }] }, { positionId: 'CTR', facilityId: 'CENTER', frequencies: [] }],
    bays: [{ bayId: 'ap-sfa', view: 'sfa-freqs', facilityId: 'INCIRLIK', positionId: 'AP', sfaPool: [{ rackId: 'freq-1', mhz: 232.1, use: 'INITIAL_CONTACT' }, { rackId: 'freq-2', mhz: 233.1, use: 'ROTATION' }] }],
    frequencies: [{ ...ROWS[0], mhz: 275.8, setAt: null, setBy: null }, { facilityId: 'CENTER', kind: 'POSITION', positionId: 'CTR', label: 'CTR', mhz: 300, defaultMhz: 300 }],
  });
  assert.equal(fs.getFrequencyRows().length, 2);
  state.applyEfspFrequencyDelta({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', frequencies: ROWS });
  assert.equal(fs.getFrequencyRows('INCIRLIK').length, 4);
  assert.equal(fs.getFrequencyRows('CENTER').length, 1, 'another Facility\'s rows stay');
  assert.deepEqual(state.getEfspPosition('GC').frequencies, [{ label: 'GND', mhz: 275.925 }]);
  assert.deepEqual(state.getEfspBays()[0].sfaPool.map(p => p.mhz), [232.1, 240.25]);
  assert.deepEqual(fs.positionFrequenciesOf(ROWS, 'INCIRLIK'), { GC: [{ label: 'GND', mhz: 275.925 }], LC: [{ label: 'TWR', mhz: 251 }] });
  assert.equal(fs.sfaPoolOf(ROWS, 'CENTER'), null);
  state._resetEfspStateForTest();
  assert.deepEqual(fs.getFrequencyRows(), []);
});

// ── run-time rows (crc-sync docs/adr/0138) ──────────────────────────────────────────────────────────────────────────

const ADDED = { facilityId: 'INCIRLIK', kind: 'POSITION', positionId: 'CD', label: 'CLR', mhz: 251.65, defaultMhz: null, added: true, setAt: Date.UTC(2026, 9, 17, 14, 32), setBy: 'Viper' };
const ADDED_SFA = { facilityId: 'INCIRLIK', kind: 'SFA', rackId: 'freq-6', use: 'SPARE', mhz: 237.1, defaultMhz: null, added: true, setAt: 1, setBy: 'Viper' };

test('an added row is SET, its note says added, and its ops are the ones crc-sync takes', () => {
  assert.equal(fs.isFrequencySet(ADDED), true);
  assert.equal(fs.isFrequencyAdded(ADDED), true);
  assert.equal(fs.isFrequencyAdded(ROWS[0]), false);
  assert.equal(fs.frequencySetNote(ADDED), 'added · Viper 1432Z');
  assert.deepEqual(fs.removeFrequencyOp(ADDED), { kind: 'RemoveFrequency', positionId: 'CD', label: 'CLR' });
  assert.deepEqual(fs.removeFrequencyOp(ADDED_SFA), { kind: 'RemoveFrequency', rackId: 'freq-6' });
  assert.deepEqual(fs.addFrequencyOp('CD', 'CLR', 251.65), { kind: 'AddFrequency', positionId: 'CD', label: 'CLR', mhz: 251.65 });
  assert.deepEqual(fs.addFrequencyOp(null, null, 237.1), { kind: 'AddFrequency', sfa: true, mhz: 237.1 });
});

test('parseFrequencyLabel', () => {
  for (const [text, ok] of Object.entries({ GND: true, clr: true, ' TWR 2 ': true, '': false, '   ': false, ABCDEFGHIJKL: true, ABCDEFGHIJKLM: false })) {
    assert.equal(!fs.parseFrequencyLabel(text).error, ok, JSON.stringify(text));
  }
  assert.deepEqual(fs.parseFrequencyLabel(' clr '), { label: 'CLR' });
  assert.match(fs.parseFrequencyLabel('gnd', ['GND']).error, /already/);
  assert.equal(fs.FREQUENCY_LABEL_MAX, 12);
});

test('a delta adds and removes the SFA Bay\'s Racks with the pool, and empties a Position whose added row went', () => {
  state._resetEfspStateForTest();
  const pool = ROWS.filter(r => r.kind === 'SFA');
  state.applyEfspSnapshot({
    facilities: ['INCIRLIK'],
    positions: [{ positionId: 'CD', facilityId: 'INCIRLIK', frequencies: [] }],
    bays: [{ bayId: 'ap-sfa', view: 'sfa-freqs', facilityId: 'INCIRLIK', positionId: 'AP', rackIds: ['freq-1', 'freq-2'], sfaPool: pool.map(r => ({ rackId: r.rackId, mhz: r.mhz, use: r.use })) }],
    frequencies: pool,
  });
  state.applyEfspFrequencyDelta({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', frequencies: [...pool, ADDED, ADDED_SFA] });
  assert.deepEqual(state.getEfspBays()[0].rackIds, ['freq-1', 'freq-2', 'freq-6']);
  assert.deepEqual(state.getEfspPosition('CD').frequencies, [{ label: 'CLR', mhz: 251.65 }]);
  state.applyEfspFrequencyDelta({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', frequencies: pool });
  assert.deepEqual(state.getEfspBays()[0].rackIds, ['freq-1', 'freq-2']);
  assert.deepEqual(state.getEfspPosition('CD').frequencies, []);
  state._resetEfspStateForTest();
});
