// Facility files are discovered (docs/wip/DES-ROLES.md §4.5, docs/adr/0172): every efsp-facility-*.json in config/ and
// in the facility directory (CRCSYNC_EFSP_FACILITY_DIR, default state/) is one Facility, its id the file's `facility`
// key, its order the file's `displayOrder`. A facility-directory copy replaces the shipped file whole (docs/adr/0048).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const REAL_CONFIG = new URL('../config/', import.meta.url).pathname;
const SHIPPED = fs.readdirSync(REAL_CONFIG).filter(f => /^efsp-facility-.*\.json$/.test(f));
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const write = (dir, name, obj) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), typeof obj === 'string' ? obj : JSON.stringify(obj)); };

/** A temp config dir with the shipped facility files (or none) and an empty facility dir, and the env naming both. */
function scratch({ shipped = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-facility-discovery-'));
  const config = path.join(dir, 'config');
  const facilities = path.join(dir, 'facilities');
  fs.mkdirSync(config);
  if (shipped) for (const f of SHIPPED) fs.copyFileSync(path.join(REAL_CONFIG, f), path.join(config, f));
  const env = { ...process.env, CRCSYNC_CONFIG_DIR: config, CRCSYNC_STATE_DIR: path.join(dir, 'state'), CRCSYNC_EFSP_FACILITY_DIR: facilities };
  for (const k of Object.keys(env)) if (k.startsWith('CRCSYNC_EFSP_FACILITY_CONFIG_PATH')) delete env[k];
  return { dir, config, facilities, env };
}

function testfield(order = 5) {
  const roles = { TF_OPS: 'OPS', TF_CD: 'CD', TF_GC: 'GC', TF_LC: 'LC' };
  const ids = Object.keys(roles);
  return {
    facility: 'TESTFIELD', displayOrder: order, positions: ids,
    positionClasses: { TF_OPS: 'BASOPS', TF_CD: 'MILITARY_ATC', TF_GC: 'MILITARY_ATC', TF_LC: 'MILITARY_ATC' },
    positionRoles: roles, positionLetters: { TF_OPS: 'O', TF_CD: 'D', TF_GC: 'G', TF_LC: 'T' }, consolidation: {}, handBack: {},
    positionRadars: Object.fromEntries(ids.map(id => [id, []])), hiddenBlocks: {},
    bays: Object.fromEntries(ids.map(id => [id, [{ bayId: `${id.toLowerCase()}-bay`, rackIds: ['r1'] }]])),
    dataOnly: false, aitAuthorized: false,
  };
}

test('the shipped files alone: the shipped Facilities in display order, RANGES last', () => {
  const s = scratch();
  assert.deepEqual(createFacilityConfig({ env: s.env }).getFacilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'RANGES']);
});

test('a Facility only in the facility directory is discovered and sorts by its displayOrder', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-testfield.json', testfield(5));
  const fc = createFacilityConfig({ env: s.env });
  assert.deepEqual(fc.getFacilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'TESTFIELD', 'RANGES']);
  assert.deepEqual(fc.getPositionSet('TESTFIELD'), ['TF_OPS', 'TF_CD', 'TF_GC', 'TF_LC']);
});

test('displayOrder decides the order, not the file name', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-aaa.json', testfield(9));
  const fc = createFacilityConfig({ env: s.env });
  assert.equal(fc.getFacilityIds().at(-2), 'TESTFIELD');
});

test('a displayOrder that is not a positive integer is refused by the schema', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-testfield.json', testfield(0.5));
  assert.throws(() => createFacilityConfig({ env: s.env }), /efsp-facility-testfield\.json.*displayOrder must be a positive integer/);
});

test('two files with one displayOrder stop start-up naming both files', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-testfield.json', testfield(1));
  assert.throws(() => createFacilityConfig({ env: s.env }), (e) =>
    /displayOrder 1/.test(e.message) && e.message.includes('efsp-facility-testfield.json') && e.message.includes('efsp-facility-incirlik.json'));
});

test('a facility-directory copy replaces the shipped file whole', () => {
  const s = scratch();
  const center = read(s.config, 'efsp-facility-center.json');
  center.positions = ['CTR', 'CTR2']; center.positionClasses.CTR2 = 'CIVIL_ATC'; center.positionRoles.CTR2 = 'CTR'; center.positionLetters.CTR2 = 'C';
  write(s.facilities, 'efsp-facility-center.json', center);
  assert.deepEqual(createFacilityConfig({ env: s.env }).getPositionSet('CENTER'), ['CTR', 'CTR2']);
});

test('without CRCSYNC_EFSP_FACILITY_DIR the facility directory is state/', () => {
  const s = scratch();
  delete s.env.CRCSYNC_EFSP_FACILITY_DIR;
  write(s.env.CRCSYNC_STATE_DIR, 'efsp-facility-testfield.json', testfield(5));
  assert.ok(createFacilityConfig({ env: s.env }).getFacilityIds().includes('TESTFIELD'));
});

test('two files claiming one Facility id stop start-up naming both files', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-other.json', { ...read(s.config, 'efsp-facility-center.json'), displayOrder: 7 });
  assert.throws(() => createFacilityConfig({ env: s.env }), (e) =>
    /Facility CENTER/.test(e.message) && e.message.includes('efsp-facility-other.json') && e.message.includes('efsp-facility-center.json'));
});

test('a file claiming RANGES stops start-up: RANGES is derived, never a file', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-ranges.json', { ...testfield(6), facility: 'RANGES' });
  assert.throws(() => createFacilityConfig({ env: s.env }), /efsp-facility-ranges\.json.*RANGES/);
});

test('a file whose facility id breaks the id rule stops start-up naming the file and the reason', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-testfield.json', { ...testfield(6), facility: '' });
  assert.throws(() => createFacilityConfig({ env: s.env }), (e) =>
    e.message.includes('efsp-facility-testfield.json') && /"" is not a Facility id/.test(e.message));
});

test('one Position id in two files stops start-up naming the Position and both files', () => {
  const s = scratch();
  const tf = testfield(5);
  tf.positions = [...tf.positions, 'GC']; tf.positionClasses.GC = 'MILITARY_ATC'; tf.positionRoles.GC = 'GC'; tf.positionLetters.GC = 'G';
  tf.positionRadars.GC = []; tf.bays.GC = [{ bayId: 'tf-gc2', rackIds: ['r1'] }];
  write(s.facilities, 'efsp-facility-testfield.json', tf);
  assert.throws(() => createFacilityConfig({ env: s.env }), (e) =>
    /Position GC is in both/.test(e.message) && e.message.includes('efsp-facility-testfield.json') && e.message.includes('efsp-facility-incirlik.json'));
});

test('one Bay id in two Facilities stops start-up naming the Bay and both files (DES-ROLES §4.3)', () => {
  const s = scratch();
  const tf = testfield(5);
  tf.bays.TF_OPS = [{ bayId: 'ops-proposed', rackIds: ['r1'] }];
  write(s.facilities, 'efsp-facility-testfield.json', tf);
  assert.throws(() => createFacilityConfig({ env: s.env }), (e) =>
    /Bay ops-proposed is in both/.test(e.message) && e.message.includes('efsp-facility-testfield.json') && e.message.includes('efsp-facility-incirlik.json'));
});

for (const suffix of ['-search', '-with']) {
  test(`a file Bay id ending ${suffix} stops start-up: the client's pseudo-Bays end so`, () => {
    const s = scratch();
    const tf = testfield(5);
    tf.bays.TF_OPS = [{ bayId: `tf_ops${suffix}`, rackIds: ['r1'] }];
    write(s.facilities, 'efsp-facility-testfield.json', tf);
    assert.throws(() => createFacilityConfig({ env: s.env }), (e) =>
      e.message.includes(`tf_ops${suffix}`) && e.message.includes(suffix) && e.message.includes('efsp-facility-testfield.json'));
  });
}

test('stray files that are not efsp-facility-<name>.json are ignored', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-incirlik.json.bak', '{ not json');
  write(s.facilities, 'efsp-facilities.json', '{ not json');
  write(s.facilities, '.efsp-facility-x.json.swp', '{ not json');
  write(s.facilities, 'efsp-facility-Upper.json', '{ not json');
  assert.deepEqual(createFacilityConfig({ env: s.env }).getFacilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'RANGES']);
});

test('no facility file anywhere is a start-up error', () => {
  const s = scratch({ shipped: false });
  assert.throws(() => createFacilityConfig({ env: s.env }), /no facility files \(efsp-facility-\*\.json\)/);
});

test('a facility file that is not JSON stops start-up naming the file', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-carrier.json', '{ not json');
  assert.throws(() => createFacilityConfig({ env: s.env }), /efsp-facility-carrier\.json: cannot read this facility file/);
});

test('an old per-file variable still set stops start-up naming it and CRCSYNC_EFSP_FACILITY_DIR', () => {
  for (const name of ['CRCSYNC_EFSP_FACILITY_CONFIG_PATH', 'CRCSYNC_EFSP_FACILITY_CONFIG_PATH_CENTER']) {
    const s = scratch();
    s.env[name] = '/x';
    assert.throws(() => createFacilityConfig({ env: s.env }), (e) => e.message.includes(name) && e.message.includes('CRCSYNC_EFSP_FACILITY_DIR'), name);
  }
});

test('setFacilityConfig writes the Facility\'s file in the facility directory, never config/, and a restart reads it back', () => {
  const s = scratch();
  const before = fs.readFileSync(path.join(s.config, 'efsp-facility-center.json'), 'utf8');
  const fc = createFacilityConfig({ env: s.env });
  assert.equal(fc.setFacilityConfig({ ...fc.getFacilityConfig('CENTER'), aitAuthorized: true }, 'CENTER'), true);
  assert.equal(read(s.facilities, 'efsp-facility-center.json').aitAuthorized, true);
  assert.equal(fs.readFileSync(path.join(s.config, 'efsp-facility-center.json'), 'utf8'), before);
  assert.equal(createFacilityConfig({ env: s.env }).getFacilityConfig('CENTER').aitAuthorized, true);
});

test('setFacilityConfig writes a facility-directory-only Facility back to its own file name', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-tf.json', testfield(5));
  const fc = createFacilityConfig({ env: s.env });
  assert.equal(fc.setFacilityConfig({ ...fc.getFacilityConfig('TESTFIELD'), aitAuthorized: true }, 'TESTFIELD'), true);
  assert.equal(read(s.facilities, 'efsp-facility-tf.json').aitAuthorized, true);
});

test('getShippedConfig reads the config/ file whose facility key matches, ignoring the facility-directory copy', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-center.json', { ...read(s.config, 'efsp-facility-center.json'), aitAuthorized: true });
  const fc = createFacilityConfig({ env: s.env });
  assert.equal(fc.getFacilityConfig('CENTER').aitAuthorized, true);
  assert.equal(fc.getShippedConfig('CENTER').aitAuthorized, false);
});

test('setFacilityConfig refuses a change that would clash with another file (Position id, displayOrder), and saves nothing', () => {
  const s = scratch();
  const fc = createFacilityConfig({ env: s.env });
  const c = fc.getFacilityConfig('INCIRLIK');
  c.positions.push('CTR'); c.positionClasses.CTR = 'MILITARY_ATC'; c.positionRoles.CTR = 'AP'; c.positionLetters.CTR = 'A';
  c.positionRadars.CTR = []; c.bays.CTR = [{ bayId: 'x-ctr', rackIds: ['r1'] }];
  const dupPosition = fc.setFacilityConfig(c, 'INCIRLIK');
  assert.equal(dupPosition.ok, false);
  assert.match(dupPosition.detail, /Position CTR is in both/);
  const order = { ...fc.getFacilityConfig('INCIRLIK'), displayOrder: 2 };
  const dupOrder = fc.setFacilityConfig(order, 'INCIRLIK');
  assert.equal(dupOrder.ok, false);
  assert.match(dupOrder.detail, /displayOrder 2 is in both/);
  assert.equal(fc.facilityOf('CTR'), 'CENTER');
  assert.equal(fs.existsSync(path.join(s.facilities, 'efsp-facility-incirlik.json')), false);
  assert.doesNotThrow(() => createFacilityConfig({ env: s.env }));
});

test('a near-miss file name is not loaded, and start-up warns naming it', () => {
  const s = scratch();
  write(s.facilities, 'efsp-facility-Konya.json', testfield(5));
  write(s.facilities, 'efsp-facility-konya_afb.JSON', testfield(6));
  const { nearMissFacilityFiles } = require('../src/efsp/facility-files.js');
  assert.deepEqual(nearMissFacilityFiles(s.env).map(f => path.basename(f)).sort(), ['efsp-facility-Konya.json', 'efsp-facility-konya_afb.JSON']);
  write(s.facilities, 'efsp-facility-incirlik.json.bak', '{}');
  assert.equal(nearMissFacilityFiles(s.env).length, 2, '.bak is a stray, not a near miss');
  assert.equal(createFacilityConfig({ env: s.env }).getFacilityIds().includes('TESTFIELD'), false);
});

test('planFields across the files (DES-V26 §3.1): a second "*" stops start-up, and setFacilityConfig refuses one', () => {
  const s = scratch();
  const fc = createFacilityConfig({ env: s.env });
  const r = fc.setFacilityConfig({ ...fc.getFacilityConfig('TACTICAL'), planFields: ['*'] }, 'TACTICAL');
  assert.equal(r.ok, false);
  assert.match(r.detail, /planFields "\*" is in both/);
  assert.equal(fc.setFacilityConfig({ ...fc.getFacilityConfig('CENTER'), planFields: [] }, 'CENTER').ok, false, 'LTAG with no "*"');
  write(s.facilities, 'efsp-facility-testfield.json', { ...testfield(), planFields: ['*'] });
  assert.throws(() => createFacilityConfig({ env: s.env }), /planFields "\*" is in both/);
});
