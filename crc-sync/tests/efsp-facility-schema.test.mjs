import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const schema = require('../src/efsp/facility-schema.js');
const CONFIG = path.join(import.meta.dirname, '../config');
const IDS = ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER'];
const shipped = (id) => JSON.parse(fs.readFileSync(path.join(CONFIG, `efsp-facility-${id.toLowerCase()}.json`), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const reject = (candidate, fragment) => {
  const r = schema.validateFacilityConfig(candidate);
  assert.equal(r.ok, false, `expected a rejection containing "${fragment}"`);
  assert.match(r.detail, new RegExp(fragment));
};

test('every shipped facility JSON is a complete, valid facility config', () => {
  for (const id of IDS) assert.deepEqual(schema.validateFacilityConfig(shipped(id), id), { ok: true }, id);
});

test('a missing required key is named', () => {
  for (const key of Object.keys(schema.REQUIRED_KEYS)) {
    const c = shipped('INCIRLIK'); delete c[key];
    reject(c, `missing required key ${key}`);
  }
});

test('a required key of the wrong type is rejected', () => {
  const c = shipped('CENTER'); c.positions = 'CTR';
  reject(c, 'positions must be an array');
  const d = shipped('CENTER'); d.dataOnly = 'no';
  reject(d, 'dataOnly must be a boolean');
});

test('the file must name the Facility it is loaded as', () => {
  assert.equal(schema.validateFacilityConfig(shipped('CENTER'), 'INCIRLIK').ok, false);
});

test('a Bay under an unknown Position is rejected', () => {
  const c = shipped('CENTER'); c.bays.NOPE = c.bays.CTR;
  reject(c, 'unknown Position NOPE');
});

test('a Bay needs Racks: none, a blank one, or a repeat is rejected', () => {
  for (const racks of [[], [''], ['a', 'a'], undefined]) {
    const c = shipped('CENTER'); c.bays.CTR[0].rackIds = racks;
    reject(c, 'rackIds must be a non-empty list of unique Rack ids');
  }
});

test('a bayId used twice is rejected', () => {
  const c = shipped('CENTER'); c.bays.CTR[1].bayId = c.bays.CTR[0].bayId;
  reject(c, 'used twice');
});

test('holdsStripType must be a known strip type', () => {
  const c = shipped('CENTER'); c.bays.CTR.find(b => b.holdsStripType).holdsStripType = 'NOPE';
  reject(c, 'holdsStripType "NOPE" is not a strip type');
});

test('consolidation is a list of offered Positions: known members, not itself, no repeats, non-empty, never a string', () => {
  // A name outside the file is not refused here: consolidation may name another Facility's Position, which the
  // check across the files judges (facility-schema-topology.js checkTopology, efsp-topology.test.mjs).
  const a = shipped('INCIRLIK'); a.consolidation.CD = ['GC', 'CTR'];
  assert.deepEqual(schema.validateFacilityConfig(a), { ok: true });
  const b = shipped('INCIRLIK'); b.consolidation.NOPE = ['CD'];
  reject(b, 'consolidation names unknown Position NOPE');
  const self = shipped('INCIRLIK'); self.consolidation.CD = ['GC', 'CD'];
  reject(self, 'consolidation.CD names itself');
  const rep = shipped('INCIRLIK'); rep.consolidation.CD = ['GC', 'GC'];
  reject(rep, 'consolidation.CD names GC twice');
  const empty = shipped('INCIRLIK'); empty.consolidation.CD = [];
  reject(empty, 'consolidation.CD must not be empty');
  const str = shipped('INCIRLIK'); str.consolidation.CD = 'GC';
  reject(str, 'must be a list of Positions offered the hat');
  reject(str, 'handBack');
});

test('consolidation lists have no loop check: two lanes may name each other (docs/adr/0110 §1)', () => {
  assert.equal(schema.validateFacilityConfig(shipped('CARRIER'), 'CARRIER').ok, true);
  const c = shipped('INCIRLIK'); c.consolidation.AP = ['LC']; // LC: [AP] and AP: [LC]
  assert.equal(schema.validateFacilityConfig(c, 'INCIRLIK').ok, true);
});

test('handBack is the one-hop shape with a loop check, and a Position is in consolidation or handBack, not both', () => {
  const a = shipped('TACTICAL'); a.handBack.AIC = 'NOPE';
  reject(a, 'handBack.AIC names unknown Position NOPE');
  const b = shipped('TACTICAL'); b.handBack.TAC_C2 = 'AIC';
  reject(b, 'handBack loops');
  const c = shipped('TACTICAL'); c.consolidation.AIC = ['TAC_C2'];
  reject(c, 'AIC is in both consolidation and handBack');
  const d = shipped('TACTICAL'); delete d.handBack;
  reject(d, 'missing required key handBack');
});

test('every Position needs a class', () => {
  const c = shipped('TACTICAL'); delete c.positionClasses.JTAC;
  reject(c, 'no class for Position JTAC');
});

test('hiddenBlocks must name a known strip type', () => {
  const c = shipped('CENTER'); c.hiddenBlocks.NOPE = ['1'];
  reject(c, 'hiddenBlocks names unknown strip type NOPE');
});

test('validateConfig (the shape check) still rejects what it always did', () => {
  const c = clone(shipped('INCIRLIK')); c.bays.LC[0].view = 'nope';
  assert.equal(schema.validateConfig(c).ok, false);
});

test('requiring facility-config.js reads no file: a config dir that does not exist is fine until first use', () => {
  const out = require('child_process').spawnSync(process.execPath, ['-e', "require('./src/efsp/facility-config.js'); console.log('required')"], {
    cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8',
    env: { ...process.env, CRCSYNC_CONFIG_DIR: path.join(os.tmpdir(), 'no-such-config-dir-facility'), CRCSYNC_STATE_DIR: path.join(os.tmpdir(), 'no-such-state-dir-facility') },
  });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /required/);
});

// docs/adr/0118 (H136 VQ7 a): the Mode C Intruder base altitude and per-Position inhibit.
test('modeCIntruder: shipped terminal 500 ft AGL, CENTER 5,000 ft MSL with 1,500 AGL over high ground; bad values named', () => {
  assert.deepEqual(shipped('INCIRLIK').modeCIntruder, { baseAltitudeFt: 500, reference: 'AGL', inhibitedPositions: [] });
  assert.deepEqual(shipped('CENTER').modeCIntruder, { baseAltitudeFt: 5000, reference: 'MSL', highTerrainAglFt: 1500, inhibitedPositions: [] });
  const over = shipped('INCIRLIK'); over.modeCIntruder.baseAltitudeFt = 800;
  reject(over, 'from 0 to 500 ft AGL');
  const ref = shipped('CENTER'); ref.modeCIntruder.reference = 'QNH';
  reject(ref, 'reference must be one of AGL, MSL');
  const stray = shipped('CENTER'); stray.modeCIntruder.inhibit = true;
  reject(stray, 'modeCIntruder: unknown key');
  const pos = shipped('INCIRLIK'); pos.modeCIntruder.inhibitedPositions = ['CTR'];
  reject(pos, 'inhibitedPositions names unknown Position CTR');
  const agl = shipped('INCIRLIK'); agl.modeCIntruder.highTerrainAglFt = 1500;
  reject(agl, 'only to an MSL base altitude');
  const none = shipped('INCIRLIK'); delete none.modeCIntruder;
  assert.deepEqual(schema.validateFacilityConfig(none, 'INCIRLIK'), { ok: true }, 'optional');
  assert.deepEqual({ ...schema.MCI_DEFAULT }, { baseAltitudeFt: 500, reference: 'AGL', highTerrainAglFt: null, inhibitedPositions: [] });
});

// H162 (U-SURFACE): the Positions that see the airport surface. Optional; a list of this Facility's Positions, no repeats.
test('airportSurfacePositions: Incirlik ships GC and LC, the others none; unknown, repeated or malformed refused', () => {
  assert.deepEqual(shipped('INCIRLIK').airportSurfacePositions, ['GC', 'LC']);
  for (const id of IDS.filter(i => i !== 'INCIRLIK')) assert.equal(shipped(id).airportSurfacePositions, undefined, id);
  const unknown = shipped('INCIRLIK'); unknown.airportSurfacePositions = ['GC', 'CTR'];
  reject(unknown, 'airportSurfacePositions references unknown Position CTR');
  const twice = shipped('INCIRLIK'); twice.airportSurfacePositions = ['GC', 'GC'];
  reject(twice, 'airportSurfacePositions must be a list of unique Position ids');
  const notList = shipped('INCIRLIK'); notList.airportSurfacePositions = { GC: true };
  reject(notList, 'airportSurfacePositions must be a list');
  const blank = shipped('INCIRLIK'); blank.airportSurfacePositions = [''];
  reject(blank, 'airportSurfacePositions must be a list');
  const empty = shipped('CENTER'); empty.airportSurfacePositions = [];
  assert.deepEqual(schema.validateFacilityConfig(empty, 'CENTER'), { ok: true }, 'empty is none');
  const other = shipped('CENTER'); other.airportSurfacePositions = ['CTR'];
  assert.deepEqual(schema.validateFacilityConfig(other, 'CENTER'), { ok: true }, 'any Facility may list its own');
});

test('a facility file still carrying standingReleases is refused with the reason (docs/adr/0174)', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(CONFIG, 'efsp-facility-incirlik.json'), 'utf8'));
  assert.equal('standingReleases' in cfg, false, 'no shipped file carries it');
  cfg.standingReleases = [];
  const r = schema.validateFacilityConfig(cfg, 'INCIRLIK');
  assert.equal(r.ok, false);
  assert.match(r.detail, /standingReleases is no longer read: the per-runway release switch is the standing release/);
});

test('docs/adr/0174: a Bay implying HELD or PUSHBACK, or any state no strip type has, is refused with the reason', () => {
  const base = JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-incirlik.json', import.meta.url), 'utf8'));
  const withBay = (state) => {
    const c = structuredClone(base);
    c.bays.CD.push({ bayId: 'cd-held', rackIds: ['main'], impliesState: state });
    return schema.validateFacilityConfig(c);
  };
  assert.match(withBay('HELD').detail, /cd-held: impliesState "HELD" is no strip state: HELD left DEPARTURE/);
  assert.match(withBay('PUSHBACK').detail, /PUSHBACK is READY/);
  assert.match(withBay('NOPE').detail, /impliesState "NOPE" is no strip state$/);
  assert.equal(schema.validateFacilityConfig(base).ok, true);
});

test('a Facility id is upper-case letters, digits and underscores, starting with a letter; anything else is refused', () => {
  for (const id of ['', ' ', 'incirlik', 'Incirlik', '1ST', '_X', 'IN-CIRLIK', 'IN CIRLIK', 'INCİRLİK', 'X\n']) {
    const c = shipped('INCIRLIK'); c.facility = id;
    const r = schema.validateFacilityConfig(c);
    assert.equal(r.ok, false, `${JSON.stringify(id)} must be refused`);
    assert.match(r.detail, /facility .* is not a Facility id: upper-case letters, digits and underscores, starting with a letter/);
  }
  for (const id of ['K', 'KONYA', 'CARRIER2', 'GEN_10']) {
    const c = shipped('INCIRLIK'); c.facility = id;
    assert.deepEqual(schema.validateFacilityConfig(c), { ok: true }, `${id} is a Facility id`);
  }
  for (const id of IDS) assert.match(id, schema.FACILITY_ID, `shipped ${id}`);
  assert.match('RANGES', schema.FACILITY_ID, 'the derived Facility too');
});
