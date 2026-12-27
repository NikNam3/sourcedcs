// Discovering, reading and judging the state-model facility files (STATE-MODEL-PLAN-S2 Task 3; docs/adr/0172's
// discovery, kept): config/ and CRCSYNC_EFSP_FACILITY_DIR (default state/), a facility-directory copy replaces the
// shipped file whole, and every file and the set are judged before anything runs. The checks across files are
// checks.js's: one Facility id, Position id and displayOrder per file, a field in one file, ADR 0175 §1's planFields,
// and Q21's one posting target per towered field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isConnected } = require('../src/positions/connected.js');
const { loadFacilities, FacilityFileError } = require('../src/facility/load.js');
const { checkAcross } = require('../src/facility/checks.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, `efsp-facility-${name}.json`), 'utf8'));

/** A temp config dir and state dir; `files` maps `<dir>/<name>` to a JSON value or a raw string. */
function setup(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'facility-load-'));
  const configDir = path.join(root, 'config');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(configDir);
  fs.mkdirSync(stateDir);
  for (const [where, value] of Object.entries(files)) {
    const [dir, name] = where.split('/');
    fs.writeFileSync(path.join(dir === 'config' ? configDir : stateDir, name), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return { root, configDir, stateDir, env: { CRCSYNC_CONFIG_DIR: configDir, CRCSYNC_STATE_DIR: stateDir } };
}

const SHIPPED = () => ({
  'config/efsp-facility-incirlik.json': read('incirlik'),
  'config/efsp-facility-center.json': read('center'),
});

// The shipped Facilities in displayOrder: Incirlik, then one per ACC on the Syria map (DES-OPENAIP §5, H308).
const SHIPPED_IDS = ['INCIRLIK', 'ANKARA', 'NICOSIA', 'ERCAN', 'ATHENS', 'DAMASCUS', 'BEIRUT', 'TELAVIV', 'AMMAN', 'BAGHDAD', 'KONYA', 'FACSFAC', 'CARRIER'];

function throwsFileError(fn, want) {
  assert.throws(fn, (e) => {
    assert.ok(e instanceof FacilityFileError, `a FacilityFileError, not ${e && e.constructor.name}: ${e && e.message}`);
    assert.match(e.message, want);
    return true;
  });
}

test('discovery reads config/ and the state dir, in displayOrder', () => {
  const s = setup({ ...SHIPPED(), 'state/efsp-facility-konya.json': read('konya') });
  try {
    const { files, directory } = loadFacilities({ env: s.env });
    assert.deepEqual(files.map(f => f.id), ['INCIRLIK', 'CENTER', 'KONYA']);
    assert.equal(files[0].readPath, path.join(s.configDir, 'efsp-facility-incirlik.json'));
    assert.equal(files[0].writePath, path.join(s.stateDir, 'efsp-facility-incirlik.json'));
    assert.equal(files[2].readPath, path.join(s.stateDir, 'efsp-facility-konya.json'));
    assert.deepEqual(directory.facilityIds(), ['INCIRLIK', 'CENTER', 'KONYA']);
    assert.ok(Object.isFrozen(files[0].config), 'a loaded config is frozen');
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('CRCSYNC_EFSP_FACILITY_DIR replaces the state dir as the facility directory', () => {
  const s = setup(SHIPPED());
  const own = path.join(s.root, 'own');
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(own, 'efsp-facility-konya.json'), JSON.stringify(read('konya')));
  try {
    const { files } = loadFacilities({ env: { ...s.env, CRCSYNC_EFSP_FACILITY_DIR: own } });
    assert.equal(files.find(f => f.id === 'KONYA').readPath, path.join(own, 'efsp-facility-konya.json'));
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('the state copy replaces the shipped file whole', () => {
  const copy = read('incirlik');
  copy.displayOrder = 7;
  delete copy.modeCIntruder; // whole: the shipped key does not come back
  const s = setup({ ...SHIPPED(), 'state/efsp-facility-incirlik.json': copy });
  try {
    const { files, directory } = loadFacilities({ env: s.env });
    const incirlik = files.find(f => f.id === 'INCIRLIK');
    assert.equal(incirlik.readPath, path.join(s.stateDir, 'efsp-facility-incirlik.json'));
    assert.equal(incirlik.config.displayOrder, 7);
    assert.equal(incirlik.config.modeCIntruder, undefined);
    assert.deepEqual(directory.facilityIds(), ['CENTER', 'INCIRLIK']);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('an old-format state copy stops start-up, naming the file', () => {
  const old = read('incirlik');
  old.bays = {};
  const s = setup({ ...SHIPPED(), 'state/efsp-facility-incirlik.json': old });
  try {
    const file = path.join(s.stateDir, 'efsp-facility-incirlik.json');
    throwsFileError(() => loadFacilities({ env: s.env }), new RegExp(`${file.replace(/[.\\/]/g, '\\$&')}: bays: old facility format \\(ADR 0177\\): rewrite the file`));
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('the shipped files are the new format (Task 14 replaced them) and load', () => {
  const dir = path.join(import.meta.dirname, '../config');
  const names = fs.readdirSync(dir).filter(n => /^efsp-facility-.+\.json$/.test(n));
  const s = setup(Object.fromEntries(names.map(n => [`${n.includes('incirlik') ? 'state' : 'config'}/${n}`, fs.readFileSync(path.join(dir, n), 'utf8')])));
  try {
    assert.deepEqual(loadFacilities({ env: s.env }).directory.facilityIds(), SHIPPED_IDS);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('a file that is not JSON names the file', () => {
  const s = setup({ ...SHIPPED(), 'state/efsp-facility-konya.json': '{ not json' });
  try {
    throwsFileError(() => loadFacilities({ env: s.env }), /efsp-facility-konya\.json: cannot read this facility file/);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('no facility files stops start-up', () => {
  const s = setup({});
  try {
    throwsFileError(() => loadFacilities({ env: s.env }), /no facility files \(efsp-facility-\*\.json\)/);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('a replaced per-file variable stops start-up', () => {
  const s = setup(SHIPPED());
  try {
    assert.throws(() => loadFacilities({ env: { ...s.env, CRCSYNC_EFSP_FACILITY_CONFIG_PATH: '/x' } }), /CRCSYNC_EFSP_FACILITY_CONFIG_PATH is no longer read/);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('the old frequency state file stops start-up', () => {
  const s = setup({ ...SHIPPED(), 'state/efsp-frequencies.json': '{}' });
  try {
    assert.throws(() => loadFacilities({ env: s.env }), /efsp-frequencies\.json is no longer read/);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('a near-miss file name is not loaded', () => {
  const s = setup({ ...SHIPPED(), 'state/efsp-facility-Konya.json': read('konya') });
  try {
    const { files } = loadFacilities({ env: s.env });
    assert.deepEqual(files.map(f => f.id), ['INCIRLIK', 'CENTER']);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('a check across files names both files', () => {
  const twin = read('konya');
  twin.facility = 'INCIRLIK';
  const s = setup({ ...SHIPPED(), 'state/efsp-facility-konya.json': twin });
  try {
    throwsFileError(() => loadFacilities({ env: s.env }), /Facility INCIRLIK is in both .*efsp-facility-incirlik\.json and .*efsp-facility-konya\.json/);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

// checks.js over in-memory files: [name, mutate({ incirlik, center, konya }), /message/]
const loaded = (set) => [
  { file: 'i.json', config: set.incirlik }, { file: 'c.json', config: set.center }, { file: 'k.json', config: set.konya },
];
const base = () => ({ incirlik: read('incirlik'), center: read('center'), konya: read('konya') });

test('the three fixtures pass the checks across files', () => {
  assert.equal(checkAcross(loaded(base())), null);
});

/** Adds a sector to a file: its Position id is the Center's code and its number (facility/sector-names.js). */
const withSector = (config, id) => { config.positions.push(id); config.positionLetters[id] = id.slice(4); };

const ACROSS = [
  ['a Facility id twice', (s) => { s.konya.facility = 'CENTER'; }, /^Facility CENTER is in both c\.json and k\.json/],
  ['a displayOrder twice', (s) => { s.konya.displayOrder = 1; }, /^displayOrder 1 is in both i\.json and k\.json/],
  ['a Position id twice', (s) => { s.center.positions.push('AP'); }, /^Position AP is in both i\.json and c\.json/],
  ['the sector code of two Centers, though no number is in both (ADR 0198)', (s) => { withSector(s.center, 'LTAA1L'); withSector(s.konya, 'LTAA9U'); },
    /^sector code LTAA is in both c\.json and k\.json/],
  ['a field in two files', (s) => { s.konya.fields.LTAG = s.konya.fields.LTAZ; delete s.konya.fields.LTAZ; }, /^field LTAG is in both i\.json and k\.json/],
  ['a plan field in two files', (s) => { s.center.planFields = ['*', 'LTAG']; }, /^planFields LTAG is in both i\.json and c\.json/],
  ['two catch-alls', (s) => { s.konya.planFields = ['*']; }, /^planFields "\*" is in both c\.json and k\.json/],
  ['no catch-all', (s) => { s.center.planFields = []; }, /^planFields LTAG is received by i\.json, but no facility file names "\*"/],
  ['a frequency owner twice', (s) => { s.konya.frequencyOwners.push('LTAG'); s.konya.positionServices.KONYA_OPS = ['LTAG/OPS']; },
    /^LTAG is in the frequencyOwners of both i\.json and k\.json/],
  ['an outside agency named like a Position', (s) => { s.incirlik.transfers.push({ from: 'AP', outside: 'CTR', flow: 'outbound' }); },
    /^i\.json transfers\[8\]\.outside: CTR is a Position of c\.json/],
  ['two CD working a towered field (Q21)', (s) => {
    s.konya.positions.push('KONYA_CD2');
    s.konya.positionRoles.KONYA_CD2 = 'CD';
    s.konya.fields.LTAZ.positions.push('KONYA_CD2');
  }, /^k\.json fields\.LTAZ: plans post to the one CD working it, else to the one GC; it has 2 CD \(KONYA_CD, KONYA_CD2\)/],
  ['no CD and two GC working a towered field (ADR 0212)', (s) => {
    s.konya.fields.LTAZ.positions = [...s.konya.fields.LTAZ.positions.filter(p => p !== 'KONYA_CD'), 'KONYA_GC1'];
  }, /^k\.json fields\.LTAZ: plans post to the one CD working it, else to the one GC; it has 2 GC \(KONYA_GC2, KONYA_GC1\)/],
  ['two AP receiving a field they do not tower (ADR 0191)', (s) => {
    s.konya.planFields = ['LTAN', 'LTAZ', 'LTXS'];
    s.konya.positions.push('KONYA_AP2');
    s.konya.positionRoles.KONYA_AP2 = 'AP';
  }, /^k\.json planFields LTXS: a pickup posts to the one AP, else the one CTR; it has 2 AP \(KONYA_AP, KONYA_AP2\)/],
  ['a catch-all with no AP and two CTR (ADR 0191)', (s) => {
    s.center.positions.push('CTR2');
    s.center.positionRoles.CTR2 = 'CTR';
  }, /^c\.json planFields "\*": a pickup posts to the one AP, else the one CTR; it has no AP and 2 CTR \(CTR, CTR2\)/],
  ['a catch-all with no AP and no CTR (ADR 0191)', (s) => {
    s.center.positionRoles.CTR = 'OPS';
  }, /^c\.json planFields "\*": .* it has no AP and 0 CTR \(ADR 0191\)$/],
];

for (const [name, mutate, want] of ACROSS) {
  test(`refused across files: ${name}`, () => {
    const s = base();
    mutate(s);
    assert.match(String(checkAcross(loaded(s))?.reason), want);
  });
}

test('a file receiving a satellite with its one AP passes (ADR 0191)', () => {
  const s = base();
  s.incirlik.planFields = ['LTAG', 'LTXS'];
  assert.equal(checkAcross(loaded(s)), null);
});

test('two Centers may have a sector of the same number under two codes', () => {
  const s = base();
  withSector(s.center, 'LTAA15L');
  withSector(s.konya, 'LTAN15L');
  assert.equal(checkAcross(loaded(s)), null);
});

test('two CTR and the catch-all pass when the file names its planPickup', () => {
  const s = base();
  s.center.positions.push('CTR2');
  s.center.positionRoles.CTR2 = 'CTR';
  s.center.planPickup = 'CTR2';
  assert.equal(checkAcross(loaded(s)), null);
});

test('a towered field no file receives plans for needs no posting target', () => {
  const s = base();
  s.konya.planFields = ['LTAN'];
  s.konya.fields.LTAZ.positions = s.konya.fields.LTAZ.positions.filter(p => p !== 'KONYA_CD');
  assert.equal(checkAcross(loaded(s)), null);
});

test('Ankara\'s sectors: combinesWith names every Position of the file, and all of them hang together', () => {
  const { directory } = loadFacilities({ env: {} });
  const all = directory.positionsOf('ANKARA');
  const combines = directory.combinesWith('ANKARA');
  assert.equal(all.length, 48);
  assert.deepEqual(Object.keys(combines), all);
  assert.equal(isConnected(combines, all), true);
  const services = Object.values(directory.positionServicesOf('ANKARA')).flat();
  assert.equal(new Set(services).size, services.length, 'no two sectors work one frequency record');
});
