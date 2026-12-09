// tools/split-board.js (STATE-MODEL-PLAN-S2 Task 14; DES §11: the non-flight parts of efsp-board.json carry over): the
// old Board's airspaces (and their edits) and the code allocator go to efsp-stores.json, its ON_REQ release switches
// become REQUIRED runway-end place facts in a fresh flight-world.json; an existing target is refused; the old file stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFlightStore } = require('../src/flight-runtime/store/flight-store.js');
const { loadFacilities } = require('../src/facility/load.js');
const { CodeAllocator } = require('../src/efsp/code-allocator.js');
const { readWorldFile } = require('../src/flight-runtime/store/persist.js');

const TOOL = path.join(import.meta.dirname, '../tools/split-board.js');
const CONFIG = path.join(import.meta.dirname, '../config');

const MOA = {
  airspaceId: 'MOA-9', theater: 'Syria', rev: 3, defRev: 2, state: 'SCHEDULED', updatedAt: 10, updatedBy: 'ann',
  definition: { airspaceId: 'MOA-9', name: 'Nine', type: 'MOA', controllingFacilityId: 'CENTER', controllingPositionId: 'CTR',
    workingFrequencyMhz: 134.25 },
  definitionHistory: [{ defRev: 1, at: 5, by: 'ann' }],
  transits: [{ flightDataId: 'fd-old', state: 'REQUESTED', callsign: 'OLD1' }],
};
const OLD_BOARD = {
  persistedWallAt: 1_000_000,
  boards: { INCIRLIK: { strips: [], cidSeq: 4 } },
  flightData: { flightDataList: [], codes: [['4321', 'fd-old']], recentlyReleased: [{ code: '1234', at: 999_000 }] },
  airspaces: { byTheater: { Syria: [MOA] }, seeded: { Syria: ['LTAG-CZ'] } },
  releases: { modes: { 'LTAG/05': 'ON_REQ' }, requests: [] },
};

function stateDir(board = OLD_BOARD) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-board-'));
  if (board) fs.writeFileSync(path.join(dir, 'efsp-board.json'), JSON.stringify(board));
  return dir;
}

const run = (dir) => spawnSync(process.execPath, [TOOL, dir], { encoding: 'utf8',
  env: { ...process.env, CRCSYNC_CONFIG_DIR: CONFIG, CRCSYNC_STATE_DIR: dir, CRCSYNC_EFSP_FACILITY_DIR: '' } });

test('splits releases and airspaces', () => {
  const dir = stateDir();
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'efsp-board.json')), 'the old file is never deleted');

  const stores = JSON.parse(fs.readFileSync(path.join(dir, 'efsp-stores.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(stores), ['v', 'persistedWallAt', 'airspaces', 'codes']);
  assert.deepStrictEqual(stores.airspaces.seeded, { Syria: ['LTAG-CZ'] });
  const moa = stores.airspaces.byTheater.Syria[0];
  assert.deepStrictEqual(moa.definitionHistory, MOA.definitionHistory, 'the edits come with the airspace');
  assert.deepStrictEqual([moa.state, moa.rev, moa.defRev], ['SCHEDULED', 3, 2]);
  assert.deepStrictEqual(moa.transits, [], 'a transit names an old flight: not carried');
  assert.deepStrictEqual(stores.codes, { allocated: [['4321', 'fd-old']], recentlyReleased: [{ code: '1234', at: 999_000 }] });

  // the world file reads as a fresh world with the switch REQUIRED (the store's own strict read)
  const env = { CRCSYNC_CONFIG_DIR: CONFIG, CRCSYNC_STATE_DIR: dir, CRCSYNC_EFSP_FACILITY_DIR: '' };
  const { directory } = loadFacilities({ env });
  const codeAllocator = new CodeAllocator({ clock: { now: () => 2_000_000 } });
  codeAllocator.restore(stores.codes.allocated);
  const log = { warn() {}, error() {}, info() {} };
  const store = createFlightStore({ env, clock: { now: () => 0 }, wallClock: { now: () => 2_000_000 }, directory,
    lookupsFor: () => ({}), log, signOnGraceMs: 0, codeAllocator });
  const place = store.world().places['LTAG/05'];
  assert.equal(place.facts.releaseSwitch.state, 'REQUIRED');
  assert.equal(store.world().places['LTAG/23'].facts.releaseSwitch.state, 'AUTO');
  assert.deepStrictEqual(Object.keys(store.world().flights), []);
  assert.equal(codeAllocator.isAllocated('4321'), false, 'the old Strip\'s code is released when the store reconciles');
});

test('refuses an existing target', () => {
  for (const target of ['efsp-stores.json', 'flight-world.json']) {
    const dir = stateDir();
    fs.writeFileSync(path.join(dir, target), '{}');
    const r = run(dir);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, new RegExp(`${target.replace('.', '\\.')} exists`));
    assert.equal(fs.readFileSync(path.join(dir, target), 'utf8'), '{}', 'nothing is written over it');
    const other = target === 'efsp-stores.json' ? 'flight-world.json' : 'efsp-stores.json';
    assert.ok(!fs.existsSync(path.join(dir, other)), 'nothing is half written');
  }
  const none = stateDir(null);
  const r = run(none);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /efsp-board\.json/);
});

// End review R3b I1 (DES §11: runway statuses carry over), M1 + R4 I2 (an area of a Facility no file names is dropped),
// M4 (the old audit log is archived as it is).
const worldOf = (dir) => {
  const env = { CRCSYNC_CONFIG_DIR: CONFIG, CRCSYNC_STATE_DIR: dir, CRCSYNC_EFSP_FACILITY_DIR: '' };
  const { directory } = loadFacilities({ env });
  return readWorldFile(path.join(dir, 'flight-world.json'), directory).world;
};
const runwayStatuses = (runways) => [{ facilityId: 'INCIRLIK', rev: 2, runways: runways.map(([runwayId, status]) => ({ runwayId, status,
  closure: status === 'CLOSED' ? { reason: 'FOD', at: 5, by: 'LC' } : null, suspension: null, lastInspection: null, pendingRequest: null })) }];

test('carries a runway status that is not OPEN into the runway place', () => {
  for (const status of ['CLOSED', 'SUSPENDED_WORKS', 'SUSPENDED_INSPECTION']) {
    const dir = stateDir({ ...OLD_BOARD, runwayStatuses: runwayStatuses([['05/23', status]]) });
    const r = run(dir);
    assert.equal(r.status, 0, r.stderr);
    const fact = worldOf(dir).places['LTAG/05-23'].facts.runwayStatus;
    assert.deepStrictEqual([fact.state, fact.version], [status, 1]);
    assert.match(r.stdout, new RegExp(`runway status carried: LTAG/05-23 ${status}`));
  }
  const open = stateDir({ ...OLD_BOARD, runwayStatuses: runwayStatuses([['05/23', 'OPEN']]) });
  assert.equal(run(open).status, 0);
  const fact = worldOf(open).places['LTAG/05-23'].facts.runwayStatus;
  assert.deepStrictEqual([fact.state, fact.version], ['OPEN', 0], 'OPEN is the initial: nothing moves');
});

test('refuses a runway status the facility files cannot place, naming the runway', () => {
  const cases = [
    [runwayStatuses([['09/27', 'CLOSED']]), /runway "09\/27" of "INCIRLIK", which is no runway of the facility files/],
    [[{ facilityId: 'CARRIER', runways: [{ runwayId: '05/23', status: 'CLOSED' }] }], /runway "05\/23" of "CARRIER"/],
    [runwayStatuses([['05/23', 'BROKEN']]), /runway 05\/23 of INCIRLIK has the status "BROKEN"/],
  ];
  for (const [statuses, msg] of cases) {
    const dir = stateDir({ ...OLD_BOARD, runwayStatuses: statuses });
    const r = run(dir);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, msg);
    for (const name of ['efsp-stores.json', 'flight-world.json', 'flight-archive']) assert.ok(!fs.existsSync(path.join(dir, name)), `${name}: nothing written`);
  }
});

test('drops an area whose controlling or using Facility no facility file names, and lists it', () => {
  const area = (airspaceId, definition) => ({ airspaceId, theater: 'Syria', rev: 1, defRev: 1, state: 'RETURNED', updatedAt: 1,
    updatedBy: 'SEED', definition: { airspaceId, ...definition }, definitionHistory: [], transits: [] });
  const cca = area('CVN-72-CCA', { name: 'CCA', kind: 'JURISDICTION', controllingFacilityId: 'CARRIER', controllingPositionId: 'CATCC' });
  const used = area('MOA-T', { name: 'T', type: 'MOA', controllingFacilityId: 'CENTER', controllingPositionId: 'CTR', usingFacilityId: 'TACTICAL' });
  const seeded = { Syria: ['LTAG-CZ', 'CVN-72-CCA'] };
  const dir = stateDir({ ...OLD_BOARD, airspaces: { byTheater: { Syria: [MOA, cca, used] }, seeded } });
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  const stores = JSON.parse(fs.readFileSync(path.join(dir, 'efsp-stores.json'), 'utf8'));
  assert.deepStrictEqual(stores.airspaces.byTheater.Syria.map(a => a.airspaceId), ['MOA-9']);
  assert.deepStrictEqual(stores.airspaces.seeded, seeded, 'the id stays seeded: the standing list never brings it back');
  assert.match(r.stdout, /areas dropped \(a Facility no facility file names\): CVN-72-CCA \(Syria, CARRIER\), MOA-T \(Syria, TACTICAL\)/);
});

test('copies the old audit log into the archive folder unchanged; an archive already there refuses', () => {
  const dir = stateDir();
  const live = '{"op":"CreateStrip","wallAt":2}\n{"op":"SetAirspaceState","wallAt":3}\n';
  const day = '{"op":"CreateStrip","wallAt":1}\n';
  fs.writeFileSync(path.join(dir, 'efsp-mutations.jsonl'), live);
  fs.writeFileSync(path.join(dir, 'efsp-mutations.2026-12-01.jsonl'), day);
  fs.writeFileSync(path.join(dir, 'other.jsonl'), 'x\n');
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  const archive = path.join(dir, 'flight-archive', 'efsp-mutations-pre-0177');
  assert.deepStrictEqual(fs.readdirSync(archive).sort(), ['efsp-mutations.2026-12-01.jsonl', 'efsp-mutations.jsonl']);
  assert.equal(fs.readFileSync(path.join(archive, 'efsp-mutations.jsonl'), 'utf8'), live);
  assert.equal(fs.readFileSync(path.join(archive, 'efsp-mutations.2026-12-01.jsonl'), 'utf8'), day);
  assert.equal(fs.readFileSync(path.join(dir, 'efsp-mutations.jsonl'), 'utf8'), live, 'the live log stays: the kept stores append to it');
  assert.match(r.stdout, /old audit log copied to .*efsp-mutations-pre-0177: efsp-mutations\.2026-12-01\.jsonl, efsp-mutations\.jsonl/);

  const again = stateDir();
  fs.mkdirSync(path.join(again, 'flight-archive', 'efsp-mutations-pre-0177'), { recursive: true });
  const r2 = run(again);
  assert.notEqual(r2.status, 0);
  assert.match(r2.stderr, /efsp-mutations-pre-0177 exists/);
  assert.ok(!fs.existsSync(path.join(again, 'efsp-stores.json')), 'nothing written');

  const none = stateDir();
  assert.equal(run(none).status, 0);
  assert.deepStrictEqual(fs.readdirSync(path.join(none, 'flight-archive', 'efsp-mutations-pre-0177')), [], 'no old log: an empty archive');
});
