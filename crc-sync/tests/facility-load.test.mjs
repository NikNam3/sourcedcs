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
  const shipped = (n) => fs.readFileSync(path.join(import.meta.dirname, `../config/efsp-facility-${n}.json`), 'utf8');
  const s = setup({ 'config/efsp-facility-center.json': shipped('center'), 'state/efsp-facility-incirlik.json': shipped('incirlik') });
  try {
    assert.deepEqual(loadFacilities({ env: s.env }).directory.facilityIds(), ['INCIRLIK', 'CENTER']);
  } finally { fs.rmSync(s.root, { recursive: true, force: true }); }
});

test('a file claiming the derived range Facility\'s id RANGES is refused, naming the file', () => {
  // RANGES has no file: its Positions come from the airspaces (efsp/facility-ranges.js DERIVED_FACILITY_IDS).
  const ranges = { ...read('center'), facility: 'RANGES', displayOrder: 9 };
  const s = setup({ ...SHIPPED(), 'state/efsp-facility-ranges.json': ranges });
  try {
    throwsFileError(() => loadFacilities({ env: s.env }), /efsp-facility-ranges\.json: facility: RANGES is the derived range Facility's id/);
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

const ACROSS = [
  ['a Facility id twice', (s) => { s.konya.facility = 'CENTER'; }, /^Facility CENTER is in both c\.json and k\.json/],
  ['a displayOrder twice', (s) => { s.konya.displayOrder = 1; }, /^displayOrder 1 is in both i\.json and k\.json/],
  ['a Position id twice', (s) => { s.center.positions.push('AP'); }, /^Position AP is in both i\.json and c\.json/],
  ['a field in two files', (s) => { s.konya.fields.LTAG = s.konya.fields.LTAZ; delete s.konya.fields.LTAZ; }, /^field LTAG is in both i\.json and k\.json/],
  ['a plan field in two files', (s) => { s.center.planFields = ['*', 'LTAG']; }, /^planFields LTAG is in both i\.json and c\.json/],
  ['two catch-alls', (s) => { s.konya.planFields = ['*']; }, /^planFields "\*" is in both c\.json and k\.json/],
  ['no catch-all', (s) => { s.center.planFields = []; }, /^planFields LTAG is received by i\.json, but no facility file names "\*"/],
  ['a frequency owner twice', (s) => { s.konya.frequencyOwners.push('LTAG'); s.konya.positionServices.KONYA_OPS = ['LTAG/OPS']; },
    /^LTAG is in the frequencyOwners of both i\.json and k\.json/],
  ['an outside agency named like a Position', (s) => { s.incirlik.transfers.push({ from: 'AP', outside: 'CTR', flow: 'outbound' }); },
    /^i\.json transfers\[9\]\.outside: CTR is a Position of c\.json/],
  ['two OPS working a towered field (Q21)', (s) => {
    s.konya.positions.push('KONYA_OPS2');
    s.konya.positionRoles.KONYA_OPS2 = 'OPS';
    s.konya.sections.KONYA_OPS2 = ['outbound'];
    s.konya.positionClasses.KONYA_OPS2 = 'BASOPS';
    s.konya.positionLetters.KONYA_OPS2 = 'Q';
    s.konya.positionRadars.KONYA_OPS2 = [];
    s.konya.fields.LTAZ.positions.push('KONYA_OPS2');
  }, /^k\.json fields\.LTAZ: plans post to the one OPS working it, else the one CD; it has 2 OPS \(KONYA_OPS, KONYA_OPS2\)/],
  ['no OPS and no CD working a towered field (Q21)', (s) => {
    for (const id of ['KONYA_OPS', 'KONYA_CD']) s.konya.fields.LTAZ.positions = s.konya.fields.LTAZ.positions.filter(p => p !== id);
  }, /^k\.json fields\.LTAZ: plans post to the one OPS working it, else the one CD; it has 0 OPS and 0 CD/],
];

for (const [name, mutate, want] of ACROSS) {
  test(`refused across files: ${name}`, () => {
    const s = base();
    mutate(s);
    assert.match(String(checkAcross(loaded(s))?.reason), want);
  });
}

test('a towered field no file receives plans for needs no posting target', () => {
  const s = base();
  s.konya.planFields = ['LTAN'];
  s.konya.fields.LTAZ.positions = s.konya.fields.LTAZ.positions.filter(p => p !== 'KONYA_OPS' && p !== 'KONYA_CD');
  assert.equal(checkAcross(loaded(s)), null);
});

test('a CD is the target when no OPS works the field', () => {
  const s = base();
  s.konya.fields.LTAZ.positions = s.konya.fields.LTAZ.positions.filter(p => p !== 'KONYA_OPS');
  assert.equal(checkAcross(loaded(s)), null);
});
