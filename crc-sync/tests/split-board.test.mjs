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
