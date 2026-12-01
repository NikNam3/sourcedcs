import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

/* Who works which frequency (docs/wip/DES-SSOT-P05-FREQ.md §5.1): the facility files name owners and services, never a
 * value, and five things stop start-up naming the file. The values themselves live in the SOT (docs/adr/0171). */

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const CONFIG = path.join(import.meta.dirname, '../config');
const shipped = (name) => JSON.parse(fs.readFileSync(path.join(CONFIG, `efsp-facility-${name}.json`), 'utf8'));

/** A facility config built over temp copies: `edit` changes the named shipped files before they are read. */
function build(edit = {}, { stateFile = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frequency-config-'));
  const stateDir = path.join(dir, 'state');
  fs.mkdirSync(stateDir);
  const env = { CRCSYNC_STATE_DIR: stateDir };
  const vars = { incirlik: 'CRCSYNC_EFSP_FACILITY_CONFIG_PATH', center: 'CRCSYNC_EFSP_FACILITY_CONFIG_PATH_CENTER', tactical: 'CRCSYNC_EFSP_FACILITY_CONFIG_PATH_TACTICAL', carrier: 'CRCSYNC_EFSP_FACILITY_CONFIG_PATH_CARRIER' };
  const files = {};
  for (const [name, fn] of Object.entries(edit)) {
    const c = shipped(name);
    fn(c);
    files[name] = path.join(dir, `${name}.json`);
    fs.writeFileSync(files[name], JSON.stringify(c));
    env[vars[name]] = files[name];
  }
  if (stateFile) fs.writeFileSync(path.join(stateDir, 'efsp-frequencies.json'), '{"facilities":{}}');
  return { make: () => createFacilityConfig({ env }), files, stateDir };
}

test('the shipped files load: owners, services and the SFA pool by service prefix', () => {
  const fc = build().make();
  assert.deepEqual(fc.getFacilityConfig('INCIRLIK').frequencyOwners, ['LTAG']);
  assert.deepEqual(fc.getFacilityConfig('CARRIER').frequencyOwners, ['CVN-72']);
  assert.deepEqual(fc.getFacilityConfig('CENTER').frequencyOwners, ['LTAA']);
  assert.deepEqual(fc.getFacilityConfig('TACTICAL').frequencyOwners, []);
  assert.deepEqual(fc.getFacilityConfig('INCIRLIK').positionServices.GC, ['LTAG/GND']);
  assert.deepEqual(fc.getFacilityConfig('CENTER').positionServices.CTR, ['LTAA/CTR']);
  assert.deepEqual(fc.getFacilityConfig('CARRIER').positionServices.CV_MARSHAL, ['CVN-72/MRSHL']);
  assert.equal(fc.getFacilityConfig('INCIRLIK').singleFrequencyApproach.pool.servicePrefix, 'LTAG/SFA-');
  assert.equal(fc.getFacilityConfig('INCIRLIK').positionFrequencies, undefined);
});

test('a positionServices key whose owner the Facility does not list stops start-up, naming the file', () => {
  const b = build({ incirlik: (c) => { c.positionServices.GC = ['LTAA/GND']; } });
  assert.throws(b.make, (err) => err.message.includes(b.files.incirlik) && /positionServices\.GC: LTAA\/GND is not one of this Facility's frequencyOwners/.test(err.message));
});

test('an owner in two Facilities stops start-up, naming both files', () => {
  const b = build({ center: (c) => { c.frequencyOwners = ['LTAA', 'LTAG']; }, incirlik: () => {} });
  assert.throws(b.make, (err) => err.message.includes(b.files.center) && err.message.includes(b.files.incirlik) && /LTAG is in the frequencyOwners of both INCIRLIK and CENTER/.test(err.message));
});

test('a servicePrefix whose owner is not the Facility\'s stops start-up, naming the file', () => {
  const b = build({ incirlik: (c) => { c.singleFrequencyApproach.pool.servicePrefix = 'LTAA/SFA-'; } });
  assert.throws(b.make, (err) => err.message.includes(b.files.incirlik) && /servicePrefix LTAA\/SFA-: LTAA is not one of this Facility's frequencyOwners/.test(err.message));
});

test('a leftover positionFrequencies key stops start-up, naming the file', () => {
  const b = build({ incirlik: (c) => { c.positionFrequencies = { GC: [{ label: 'GND', mhz: 275.8 }] }; } });
  assert.throws(b.make, (err) => err.message.includes(b.files.incirlik) && /positionFrequencies is no longer read/.test(err.message));
});

test('a state/efsp-frequencies.json stops start-up, naming the file', () => {
  const b = build({}, { stateFile: true });
  assert.throws(b.make, (err) => err.message.includes(path.join(b.stateDir, 'efsp-frequencies.json'))
    && err.message.includes('state file efsp-frequencies.json is no longer read: frequencies live in the SOT (docs/adr/0171); delete it after the import'));
});

test('the SFA pool needs five uses, three of them ROTATION, and its Bay\'s Racks are freq-<n> of every use', () => {
  const rejects = (fn, re) => { const b = build({ incirlik: fn }); assert.throws(b.make, re); };
  rejects((c) => { delete c.singleFrequencyApproach.pool.uses['5']; }, /needs at least 5/);
  rejects((c) => { c.singleFrequencyApproach.pool.uses['1'] = 'ROTATION'; }, /marks 4 frequencies ROTATION/);
  rejects((c) => { c.singleFrequencyApproach.pool.uses['5'] = 'GUARD'; }, /use must be one of/);
  rejects((c) => { c.singleFrequencyApproach.pool.uses.x = 'SPARE'; }, /uses key x is not a number/);
  rejects((c) => { c.singleFrequencyApproach.pool.mhz = 1; }, /unknown key "mhz"/);
  rejects((c) => { c.bays.AP.find(b => b.view === 'sfa-freqs').rackIds.pop(); }, /must be exactly the pool's/);
});
