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
  store.outbox.add({ planId: '17', status: 'active', at: 1_000_000 });
  store.planLinks.set('17', { flightId: f, noted: null, acked: null, rerouted: false, consumed: false });
  store.planLinks.set('18', { flightId: g, noted: null, acked: null, rerouted: false, consumed: false });
  const old = store.world();
  const oldLines = kit.historyLines();
  const epoch = store.epoch;
  assert.equal(Object.keys(old.requests).length, 1);
  assert.equal(kit.codeAllocator.holderOf('4123'), f);

  store.resetForMission('M2');
  const allLines = () => fs.readFileSync(path.join(kit.files.archive, 'flight-history-M1.jsonl'), 'utf8').split('\n')
    .filter(Boolean).map(l => JSON.parse(l));
  const endLines = allLines().slice(oldLines.length);

  // end review R3a C1: every ACTIVE flight ended MISSION_RESET first, one world item each in id order, its open
  // requests withdrawn (end.js)
  assert.deepStrictEqual(endLines.map(l => [l.source, l.cause]), [f, g].map(id => ['world', { subjectId: id, kind: 'end', reason: 'MISSION_RESET' }]));

  // the archive holds the old session's records, relations, requests and every item of it (from the history log)
  const archiveFile = path.join(kit.files.archive, 'M1.json');
  const archive = JSON.parse(fs.readFileSync(archiveFile, 'utf8'));
  assert.deepStrictEqual(Object.keys(archive), ['missionId', 'records', 'relations', 'requests', 'items']);
  assert.equal(archive.missionId, 'M1');
  assert.deepStrictEqual(archive.records.map(r => [r.id, r.life.reason]), [[f, 'MISSION_RESET'], [g, 'MISSION_RESET']]);
  assert.deepStrictEqual(archive.records[0].bindings, { track: 't7' });
  assert.deepStrictEqual(archive.requests, Object.values(old.requests).map(r => ({ ...r, state: 'WITHDRAWN' })));
  assert.deepStrictEqual(archive.items.map(i => i.id), allLines().map(l => l.id));
  // the session's history file moved beside its archive (mid-review R2 M10); the new session starts an empty one
  assert.deepStrictEqual(allLines().slice(0, oldLines.length), oldLines);
  assert.equal(fs.readFileSync(kit.files.history, 'utf8'), '');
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
  assert.deepStrictEqual(kit.make().world(), store.world(), 'the restart reads the reset world back');
  assert.deepStrictEqual([file.items, file.views, file.relations, file.requests], [[], {}, [], []]);

  // the next id is above every archived one (S4), also after a restart over the empty history
  const archived = [...archive.records, ...archive.requests, ...archive.items].map(x => numberOf(x.id));
  const next = ok(kit.make(), create('CD', 'VIPER11'));
  assert.ok(numberOf(next.id) > Math.max(...archived));
  assert.ok(numberOf(next.cause.subjectId) > Math.max(...archived));
  assert.deepStrictEqual(kit.historyLines().map(l => [l.id, l.missionId]), [[next.id, 'M2']]);
  ok(store, create('CD', 'VIPER12'));
  assert.equal(kit.historyLines().length, 2);


});

test('a mission id archived twice gets a second file, never over the first (S6)', () => {
  const kit = storeKit();
  const store = kit.make();
  store.resetForMission('M1');
  ok(store, create('CD', 'VIPER11'));
  store.resetForMission('M1');
  ok(store, create('CD', 'VIPER12'));
  store.resetForMission('M2');
  assert.deepStrictEqual(fs.readdirSync(kit.files.archive).sort(), ['M1-2.json', 'M1.json', 'flight-history-M1-2.jsonl',
    'flight-history-M1.jsonl']);
  const second = JSON.parse(fs.readFileSync(path.join(kit.files.archive, 'M1-2.json'), 'utf8'));
  assert.deepStrictEqual(second.records.map(r => r.callsign), ['VIPER12']);
});

const archiveOf = (kit, name) => JSON.parse(fs.readFileSync(path.join(kit.files.archive, name), 'utf8'));
const subjectsOfItems = (a) => [...new Set(a.items.map(i => i.cause.subjectId))];

test('two sessions with no mission id keep their items apart (S6; mid-review R2 M1, M10)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;     // session null, the first
  store.resetForMission('A');
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;     // session A
  store.resetForMission(null);
  const c = ok(store, create('CD', 'VIPER13')).cause.subjectId;     // session null, the second
  store.resetForMission('B');
  assert.deepStrictEqual(fs.readdirSync(kit.files.archive).sort(), ['A.json', 'flight-history-A.jsonl',
    'flight-history-no-mission-2.jsonl', 'flight-history-no-mission.jsonl', 'no-mission-2.json', 'no-mission.json']);
  for (const [name, callsign, id] of [['no-mission.json', 'VIPER11', a], ['A.json', 'VIPER12', b], ['no-mission-2.json', 'VIPER13', c]]) {
    const arc = archiveOf(kit, name);
    assert.deepStrictEqual(arc.records.map(r => r.callsign), [callsign], name);
    assert.deepStrictEqual(subjectsOfItems(arc), [id], `${name}: its items are its own records'`);
  }
  assert.equal(fs.readFileSync(kit.files.history, 'utf8'), '');
});

test('a reset whose world write fails keeps the history in place (S4 over S6; mid-review R2 M10)', () => {
  const kit = storeKit();
  const store = kit.make();
  ok(store, create('CD', 'VIPER11'));
  fs.rmSync(kit.files.world);
  fs.mkdirSync(kit.files.world);                                    // every world write now fails
  const lost = ok(store, create('CD', 'VIPER12'));                  // memory only: the file lacks its ids
  store.resetForMission('A');
  assert.deepStrictEqual(fs.readdirSync(kit.files.archive), ['no-mission.json'], 'archived, but the history not moved');
  assert.ok(kit.logs.some(l => l[1] === 'flight history not rotated: the world file does not cover its ids'));
  assert.ok(kit.historyLines().some(l => l.id === lost.id));
  fs.rmSync(kit.files.world, { recursive: true });                  // a restart over no world file
  const next = ok(kit.make(), create('CD', 'VIPER13'));
  assert.ok(numberOf(next.id) > numberOf(lost.id), 'the counter starts above the kept history');
});

test('a mission reset keeps each field\'s ATIS: the letters run on (7110.65 2-9-1: "without regard to the beginning of a new day")', () => {
  const kit = storeKit();
  const store = kit.make();
  store.resetForMission('M1');
  const broadcast = { letter: 'D', key: 'k1', observedAt: 3_600_000, text: 'INCIRLIK INFORMATION DELTA.' };
  assert.equal(store.apply({ source: 'world', subjectId: 'LTAG', fact: 'atis', kind: 'broadcast', args: broadcast }).ok, true);
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  const before = store.world().places.LTAG.facts.atis;
  store.resetForMission('M2');
  const now = store.world().places;
  assert.deepStrictEqual(now.LTAG.facts.atis, before, 'the ATIS as it was: the loop gives the new mission the next letter');
  assert.equal(now['LTAG/05'].facts.releaseSwitch.state, 'AUTO', 'every other place fact starts again');
  assert.equal(now['LTAG/05'].facts.releaseSwitch.version, 0);
});
