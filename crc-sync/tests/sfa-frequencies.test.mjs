import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { frequencyAnswer, SHIPPED } from './helpers/frequency-answer.mjs';

/* The SFA rules crc-sync checks before it sends a change to the SOT (docs/wip/DES-SSOT-P05-FREQ.md §5.2a, docs/adr/0117,
 * 0131 §4-§5, 0138 §1), and the warning when an admin hand change moves a frequency a flight is on. */

const require = createRequire(import.meta.url);
const { sfaProblem, nextSfaKey, isSfaKey, watchHandChanges } = require('../src/efsp/sfa-frequencies.js');
const { loadFacilities } = require('../src/facility/load.js');
const { createKeptFacility } = require('../src/efsp/kept-facility.js');
const { createServiceFrequencies } = require('../src/efsp/service-frequencies.js');
const log = require('../src/log.js');

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfa-frequencies-'));
// The kept facility getters over the shipped files (STATE-MODEL-PLAN-S2 Task 14, P3).
const facilityConfig = () => createKeptFacility({ directory: loadFacilities({ env: { CRCSYNC_STATE_DIR: stateDir } }).directory });

const PREFIX = 'LTAG/SFA-';
const USES = { 1: 'INITIAL_CONTACT', 2: 'ROTATION', 3: 'ROTATION', 4: 'ROTATION', 5: 'SPARE' };
const pool = (extra = []) => [
  { rackId: 'freq-1', mhz: 232.1, use: 'INITIAL_CONTACT', key: 'LTAG/SFA-1' },
  { rackId: 'freq-2', mhz: 233.1, use: 'ROTATION', key: 'LTAG/SFA-2' },
  { rackId: 'freq-3', mhz: 234.1, use: 'ROTATION', key: 'LTAG/SFA-3' },
  { rackId: 'freq-4', mhz: 235.1, use: 'ROTATION', key: 'LTAG/SFA-4' },
  { rackId: 'freq-5', mhz: 236.1, use: 'SPARE', key: 'LTAG/SFA-5' },
  ...extra,
];
const nobody = () => false;
const check = (op, inUse = nobody, p = pool()) => sfaProblem({ facilityId: 'INCIRLIK', op, pool: p, inUse });

test('a non-UHF SFA frequency is VALIDATION_ERROR', () => {
  for (const mhz of [224.975, 400, 251.1 - 130, NaN, '233.1']) {
    const set = check({ kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz });
    assert.equal(set && set.refusal, 'VALIDATION_ERROR', `Set ${mhz}`);
    assert.match(set.detail, /UHF, 225 to 399\.975 MHz/);
    assert.equal(check({ kind: 'AddFrequency', sfa: true, mhz }).refusal, 'VALIDATION_ERROR', `Add ${mhz}`);
  }
  assert.equal(check({ kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 225 }), null);
  assert.equal(check({ kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 399.975 }), null);
  assert.equal(check({ kind: 'AddFrequency', sfa: true, mhz: 240.1 }), null);
});

test('a frequency already in the pool is VALIDATION_ERROR', () => {
  const set = check({ kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 234.1 });
  assert.deepEqual(set, { refusal: 'VALIDATION_ERROR', detail: "234.100 is already the SFA pool's freq-3" });
  assert.equal(check({ kind: 'AddFrequency', sfa: true, mhz: 236.1 }).refusal, 'VALIDATION_ERROR');
  assert.equal(check({ kind: 'AddFrequency', key: 'LTAG/SFA-6', mhz: 232.1 }).refusal, 'VALIDATION_ERROR', 'an Add on an SFA key too');
  assert.equal(check({ kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 233.1 }), null, 'its own frequency is no clash');
});

test('a change under a live flight is FREQUENCY_IN_USE', () => {
  const on = (facilityId, mhz) => facilityId === 'INCIRLIK' && mhz === 233.1;
  const set = check({ kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 240.1 }, on);
  assert.equal(set.refusal, 'FREQUENCY_IN_USE');
  assert.match(set.detail, /a flight is on 233\.100/);
  assert.equal(check({ kind: 'SetFrequency', key: 'LTAG/SFA-2', mhz: 233.1 }, on), null, 'the same frequency changes nothing under the flight');
  assert.equal(check({ kind: 'SetFrequency', key: 'LTAG/SFA-3', mhz: 240.1 }, on), null, 'nobody on SFA-3');
  const spare = pool([{ rackId: 'freq-6', mhz: 237.1, use: 'SPARE', key: 'LTAG/SFA-6' }]);
  const onSpare = (f, mhz) => mhz === 237.1;
  assert.equal(check({ kind: 'RemoveFrequency', key: 'LTAG/SFA-6' }, onSpare, spare).refusal, 'FREQUENCY_IN_USE', 'a removal too');
});

test('removing an INITIAL_CONTACT or ROTATION service is VALIDATION_ERROR', () => {
  for (const key of ['LTAG/SFA-1', 'LTAG/SFA-2']) {
    const r = check({ kind: 'RemoveFrequency', key });
    assert.equal(r.refusal, 'VALIDATION_ERROR', key);
    assert.match(r.detail, /only a SPARE is removed/);
  }
});

test('removing a SPARE with nobody on it passes', () => {
  assert.equal(check({ kind: 'RemoveFrequency', key: 'LTAG/SFA-5' }), null);
  assert.equal(check({ kind: 'RemoveFrequency', key: 'LTAG/SFA-6' }, nobody, pool([{ rackId: 'freq-6', mhz: 237.1, use: 'SPARE', key: 'LTAG/SFA-6' }])), null);
});

test('nextSfaKey after SFA-1..5 is SFA-6', () => {
  assert.equal(nextSfaKey(pool(), PREFIX, USES), 'LTAG/SFA-6');
  const withSix = pool([{ rackId: 'freq-6', mhz: 237.1, use: 'SPARE', key: 'LTAG/SFA-6' }, { rackId: 'freq-8', mhz: 238.1, use: 'SPARE', key: 'LTAG/SFA-8' }]);
  assert.equal(nextSfaKey(withSix, PREFIX, USES), 'LTAG/SFA-7', 'the lowest free number above the uses');
  const empty = pool().map(p => ({ ...p, mhz: null }));
  assert.equal(nextSfaKey(empty, PREFIX, USES), 'LTAG/SFA-6', 'never a uses number, with or without its record');
});

test('isSfaKey: a key under the Facility\'s pool prefix with a number', () => {
  const fc = facilityConfig();
  assert.equal(isSfaKey('INCIRLIK', 'LTAG/SFA-2', fc), true);
  assert.equal(isSfaKey('INCIRLIK', 'LTAG/SFA-9', fc), true);
  assert.equal(isSfaKey('INCIRLIK', 'LTAG/SFA-', fc), false);
  assert.equal(isSfaKey('INCIRLIK', 'LTAG/GND', fc), false);
  assert.equal(isSfaKey('CENTER', 'LTAG/SFA-2', fc), false, 'a Facility with no pool');
  assert.equal(isSfaKey('NOPE', 'LTAG/SFA-2', fc), false);
});

test('watchHandChanges warns for a changed or gone frequency a flight is on', () => {
  const warns = [];
  const fake = { warn: (message, ctx) => warns.push([message, ctx]) };
  const flightsOn = (f, mhz) => (mhz === 233.1 ? ['VIPER11'] : mhz === 234.1 ? ['COLT21', 'COLT22'] : []);
  const before = pool().map(p => ({ facilityId: 'INCIRLIK', ...p }));
  const after = before.filter(p => p.key !== 'LTAG/SFA-3').map(p => (p.key === 'LTAG/SFA-2' ? { ...p, mhz: 240.1 } : p.key === 'LTAG/SFA-4' ? { ...p, mhz: 241.1 } : p));
  watchHandChanges({ before, after, flightsOn, log: fake });
  assert.deepEqual(warns, [
    ['SFA frequency changed under a flight', { rackId: 'freq-2', key: 'LTAG/SFA-2', flights: ['VIPER11'] }],
    ['SFA frequency changed under a flight', { rackId: 'freq-3', key: 'LTAG/SFA-3', flights: ['COLT21', 'COLT22'] }],
  ]);
  warns.length = 0;
  watchHandChanges({ before, after, flightsOn, log: fake, own: new Set(['LTAG/SFA-2', 'LTAG/SFA-3']) });
  assert.deepEqual(warns, [], 'crc-sync\'s own changes are not hand changes');
});

test('a hand change under a flight warns once and refuses nothing', () => {
  const cap = log.capture();
  try {
    const fc = facilityConfig();
    const sf = createServiceFrequencies({ facilityConfig: fc, flightsOn: (f, mhz) => (f === 'INCIRLIK' && mhz === 233.1 ? ['VIPER11'] : []) });
    sf.noteAnswer(frequencyAnswer(SHIPPED));
    assert.equal(cap.records.filter(r => r.level === 'warn').length, 0, 'the first answer is no change');
    const moved = { ...SHIPPED, 'LTAG/SFA-2': 240.1 };
    sf.noteAnswer(frequencyAnswer(moved));
    sf.noteAnswer(frequencyAnswer(moved)); // the same answer again: no second warning
    const warns = cap.records.filter(r => r.level === 'warn');
    assert.equal(warns.length, 1);
    assert.equal(warns[0].message, 'SFA frequency changed under a flight');
    assert.deepEqual(warns[0].ctx, { rackId: 'freq-2', key: 'LTAG/SFA-2', flights: ['VIPER11'] });
    assert.equal(sf.recordOf('LTAG/SFA-2').mhz, 240.1, 'the SOT has changed: the answer is taken whole');
    assert.equal(fc.getSingleFrequencyApproach('INCIRLIK').pool.find(p => p.rackId === 'freq-2').mhz, 240.1);

    cap.clear();
    const { 'LTAG/SFA-2': _gone, ...without } = moved;
    sf.noteAnswer(frequencyAnswer({ ...without, 'LTAG/SFA-2': 233.1 })); // back to 233.1: nobody was on 240.1
    assert.equal(cap.records.filter(r => r.level === 'warn').length, 0);

    sf.noteOwnChange('LTAG/SFA-2');
    sf.noteAnswer(frequencyAnswer(moved)); // crc-sync's own change: consumed, no warning
    assert.equal(cap.records.filter(r => r.level === 'warn').length, 0);
    sf.noteAnswer(frequencyAnswer(SHIPPED)); // then 240.1 -> 233.1 by hand: nobody on 240.1, still nothing
    sf.noteAnswer(frequencyAnswer(moved)); // and by hand again: the note was consumed once, so this warns
    assert.equal(cap.records.filter(r => r.level === 'warn').length, 1);

    cap.clear();
    sf.noteAnswer(null); // the SOT gone: no answer is no hand change
    sf.noteAnswer(frequencyAnswer(SHIPPED));
    assert.equal(cap.records.filter(r => r.level === 'warn').length, 0);
  } finally {
    cap.stop();
  }
});
