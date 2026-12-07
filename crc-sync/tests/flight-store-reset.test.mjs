// The mission reset (STATE-MODEL-PLAN-S2 S6, Task 9; Review Focus 5; questions.md Q34, Q35, Q39): with open requests and
// bound tracks, everything per mission goes and is archived, the places are initial, the id counter keeps counting, and
// the history log keeps the old lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { storeKit, create, entry, ok } from './helpers/flight-store-kit.mjs';

const require = createRequire(import.meta.url);
const { numberOf } = require('../src/flight-runtime/store/ids.js');

test('mission reset (S6; Review Focus 5)', () => {
  const kit = storeKit();
  const store = kit.make();
  const resets = [];
  store.onReset(r => resets.push(r));
  store.resetForMission('M1');
  assert.equal(fs.existsSync(kit.files.archive), false, 'an empty session writes no archive');
  const f = ok(store, create('CD', 'VIPER11', { beacon: '4123' })).cause.subjectId;
  const g = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  ok(store, entry(store, 'CD', f, 'control', 'offer', { to: 'GC' }));
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  store.bind(f, { track: 't7' });
  store.view('CENTER', g, { dismissed: true });
  store.outbox.add({ planId: '17', op: 'status', status: 'active' });
  store.planLinks.set('17', { flightId: f, noted: null, acked: null, rerouted: false, consumed: false });
  store.planLinks.set('18', { flightId: g, noted: null, acked: null, rerouted: false, consumed: false });
  const old = store.world();
  const oldLines = kit.historyLines();
  const epoch = store.epoch;
  assert.equal(Object.keys(old.requests).length, 1);
  assert.equal(kit.codeAllocator.holderOf('4123'), f);

  store.resetForMission('M2');

  // the archive holds the old session's records, relations, requests and every item of it (from the history log)
  const archiveFile = path.join(kit.files.archive, 'M1.json');
  const archive = JSON.parse(fs.readFileSync(archiveFile, 'utf8'));
  assert.deepStrictEqual(Object.keys(archive), ['missionId', 'records', 'relations', 'requests', 'items']);
  assert.equal(archive.missionId, 'M1');
  assert.deepStrictEqual(archive.records.map(r => r.id), [f, g]);
  assert.deepStrictEqual(archive.records[0].bindings, { track: 't7' });
  assert.deepStrictEqual(archive.requests, Object.values(old.requests));
  assert.deepStrictEqual(archive.items.map(i => i.id), oldLines.filter(l => l.missionId === 'M1').map(l => l.id));
  assert.deepStrictEqual(resets, [{ missionId: 'M1', archive: null }, { missionId: 'M2', archive: archiveFile }]);

  // the world is empty but its places, every place fact initial; items and views gone; a new epoch
  const now = store.world();
  assert.deepStrictEqual([now.flights, now.relations, now.requests], [{}, {}, {}]);
  assert.deepStrictEqual(Object.keys(now.places).sort(), Object.keys(old.places).sort());
  for (const p of Object.values(now.places)) for (const fact of Object.values(p.facts)) assert.equal(fact.version, 0, p.id);
  assert.equal(now.places['LTAG/05'].facts.releaseSwitch.state, 'AUTO');
  assert.deepStrictEqual([store.items(), store.views()], [[], {}]);
  assert.equal(store.missionId, 'M2');
  assert.notEqual(store.epoch, epoch);
  assert.equal(kit.codeAllocator.holderOf('4123'), null, 'the ended session\'s codes are free (Q35)');
  // Q39: a plan link stays only while an unsent outbox entry names its plan; the outbox stays whole
  assert.deepStrictEqual(store.planLinks.list().map(l => l.planId), ['17']);
  assert.equal(store.outbox.list().length, 1);

  const file = kit.worldFile();
  assert.equal(file.missionId, 'M2');
  assert.deepStrictEqual([file.items, file.views, file.relations, file.requests], [[], {}, [], []]);

  // the next id is above every archived one (S4); the history log keeps the old lines
  const next = ok(store, create('CD', 'VIPER11'));
  const archived = [...archive.records, ...archive.requests, ...archive.items].map(x => numberOf(x.id));
  assert.ok(numberOf(next.id) > Math.max(...archived));
  assert.ok(numberOf(next.cause.subjectId) > Math.max(...archived));
  assert.deepStrictEqual(kit.historyLines().slice(0, oldLines.length), oldLines);
  assert.equal(kit.historyLines().at(-1).missionId, 'M2');

  // the restart reads the reset world back
  assert.deepStrictEqual(kit.make().world(), store.world());
});

test('a mission id archived twice gets a second file, never over the first (S6)', () => {
  const kit = storeKit();
  const store = kit.make();
  store.resetForMission('M1');
  ok(store, create('CD', 'VIPER11'));
  store.resetForMission('M1');
  ok(store, create('CD', 'VIPER12'));
  store.resetForMission('M2');
  assert.deepStrictEqual(fs.readdirSync(kit.files.archive).sort(), ['M1-2.json', 'M1.json']);
  const second = JSON.parse(fs.readFileSync(path.join(kit.files.archive, 'M1-2.json'), 'utf8'));
  assert.deepStrictEqual(second.records.map(r => r.callsign), ['VIPER12']);
});
