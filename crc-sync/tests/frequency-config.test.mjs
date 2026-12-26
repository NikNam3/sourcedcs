import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

/* Who works which frequency (docs/wip/DES-SSOT-P05-FREQ.md §5.1): the facility files name owners and services, never a
 * value, and five things stop start-up naming the file (the facility loader's kept-key checks, src/facility/schema-kept.js,
 * since STATE-MODEL-PLAN-S2 Task 14). The values themselves live in the SOT (docs/adr/0171). */

const require = createRequire(import.meta.url);
const { loadFacilities } = require('../src/facility/load.js');

const CONFIG = path.join(import.meta.dirname, '../config');
const shipped = (name) => JSON.parse(fs.readFileSync(path.join(CONFIG, `efsp-facility-${name}.json`), 'utf8'));

/** The kept keys over temp copies: `edit` changes the named shipped files before they are read. */
function build(edit = {}, { stateFile = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frequency-config-'));
  const stateDir = path.join(dir, 'state');
  fs.mkdirSync(stateDir);
  const env = { CRCSYNC_STATE_DIR: stateDir };
  const files = {};
  for (const [name, fn] of Object.entries(edit)) {
    const c = shipped(name);
    fn(c);
    // A copy in the facility directory (state/ here) replaces the shipped file (docs/adr/0172).
    files[name] = path.join(stateDir, `efsp-facility-${name}.json`);
    fs.writeFileSync(files[name], JSON.stringify(c));
  }
  if (stateFile) fs.writeFileSync(path.join(stateDir, stateFile), '{}');
  const make = () => { const { directory } = loadFacilities({ env }); return { kept: (f) => directory.kept(f) }; };
  return { make, files, stateDir, env };
}

test('the shipped files load: owners, services and the SFA pool by service prefix', () => {
  const fc = build().make();
  assert.deepEqual(fc.kept('INCIRLIK').frequencyOwners, ['LTAG']);
  assert.deepEqual(fc.kept('ANKARA').frequencyOwners, ['LTAA']);
  assert.deepEqual(fc.kept('INCIRLIK').positionServices.GC, ['LTAG/GND']);
  assert.deepEqual(fc.kept('ANKARA').positionServices.LTAA15L, ['LTAA/CTR', 'LTAA/CTR-VHF']);
  assert.equal(fc.kept('INCIRLIK').singleFrequencyApproach.pool.servicePrefix, 'LTAG/SFA-');
  assert.equal(fc.kept('INCIRLIK').positionFrequencies, undefined);
});

test('a positionServices key whose owner the Facility does not list stops start-up, naming the file', () => {
  const b = build({ incirlik: (c) => { c.positionServices.GC = ['LTAA/GND']; } });
  assert.throws(b.make, (err) => err.message.includes(b.files.incirlik) && /positionServices\.GC: LTAA\/GND is not one of this Facility's frequencyOwners/.test(err.message));
});

test('an owner in two Facilities stops start-up, naming both files', () => {
  const b = build({ ankara: (c) => { c.frequencyOwners = ['LTAA', 'LTAG']; }, incirlik: () => {} });
  assert.throws(b.make, (err) => err.message.includes(b.files.ankara) && err.message.includes(b.files.incirlik) && /LTAG is in the frequencyOwners of both .*ankara\.json and .*incirlik\.json/.test(err.message));
});

test('a servicePrefix whose owner is not the Facility\'s stops start-up, naming the file', () => {
  const b = build({ incirlik: (c) => { c.singleFrequencyApproach.pool.servicePrefix = 'LTAA/SFA-'; } });
  assert.throws(b.make, (err) => err.message.includes(b.files.incirlik) && /servicePrefix: LTAA is not one of this Facility's frequencyOwners/.test(err.message));
});

test('a leftover positionFrequencies key stops start-up, naming the file', () => {
  const b = build({ incirlik: (c) => { c.positionFrequencies = { GC: [{ label: 'GND', mhz: 275.8 }] }; } });
  assert.throws(b.make, (err) => err.message.includes(b.files.incirlik) && /positionFrequencies: old facility format/.test(err.message));
});

test('a state/efsp-frequencies.json stops start-up, naming the file', () => {
  const b = build({}, { stateFile: 'efsp-frequencies.json' });
  assert.throws(b.make, (err) => err.message.includes(path.join(b.stateDir, 'efsp-frequencies.json'))
    && err.message.includes('efsp-frequencies.json is no longer read: frequencies live in the SOT (docs/adr/0171); delete it after the import'));
});

test('a state/efsp-stereo-routes.json stops start-up, naming the file (DES-STEREO §5)', () => {
  const b = build({}, { stateFile: 'efsp-stereo-routes.json' });
  assert.throws(b.make, (err) => err.message.includes(path.join(b.stateDir, 'efsp-stereo-routes.json'))
    && err.message.includes('efsp-stereo-routes.json is no longer read: stereo routes live in the SOT (routes.stereo, docs/adr/0187); delete it after the put'));
});

test('a CRCSYNC_EFSP_STEREO_ROUTES_PATH still set stops start-up (DES-STEREO §5)', () => {
  const b = build();
  b.env.CRCSYNC_EFSP_STEREO_ROUTES_PATH = '/x.json';
  assert.throws(b.make, /CRCSYNC_EFSP_STEREO_ROUTES_PATH is no longer read: stereo routes live in the SOT/);
});

test('the SFA pool needs five uses, three of them ROTATION', () => {
  const rejects = (fn, re) => { const b = build({ incirlik: fn }); assert.throws(b.make, re); };
  rejects((c) => { delete c.singleFrequencyApproach.pool.uses['5']; }, /needs at least 5/);
  rejects((c) => { c.singleFrequencyApproach.pool.uses['1'] = 'ROTATION'; }, /marks 4 frequencies ROTATION/);
  rejects((c) => { c.singleFrequencyApproach.pool.uses['5'] = 'GUARD'; }, /uses\.5: must be one of/);
  rejects((c) => { c.singleFrequencyApproach.pool.uses.x = 'SPARE'; }, /key x is not a number/);
  rejects((c) => { c.singleFrequencyApproach.pool.mhz = 1; }, /unknown key mhz/);
});
