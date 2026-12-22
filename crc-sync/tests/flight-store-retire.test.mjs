// ENDED records leave flight-world.json once their end can no longer be undone (end review R3a I4; S7; DES §5.9): the
// ending item gone from the kept items, or 15 wall minutes after the end. They go to the session's flight-ended.jsonl,
// which the archive reads and the mission reset rotates; an undo of such an end is NOT_UNDOABLE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { storeKit, create, entry, ok } from './helpers/flight-store-kit.mjs';

const require = createRequire(import.meta.url);
const { RETIRE_AFTER_MS } = require('../src/flight-runtime/store/retire.js');

const drop = (f, hat = 'CD') => ({ source: 'controller', hat, sessionHats: [hat], end: { subjectId: f, reason: 'DROPPED' } });
const follow = (a, b) => ({ source: 'controller', hat: 'CD', sessionHats: ['CD'], subjectId: a, relation: 'follow', kind: 'issue',
  args: { traffic: b } });
const endedFile = (kit) => path.join(kit.dir, 'flight-ended.jsonl');
const endedLines = (kit) => (fs.existsSync(endedFile(kit))
  ? fs.readFileSync(endedFile(kit), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const fileIds = (kit) => kit.worldFile().records.filter(r => r.kind === 'flight').map(r => r.id);

test('a dropped flight stays undoable 15 wall minutes, then leaves for flight-ended.jsonl; its undo is NOT_UNDOABLE (R3a I4)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  ok(store, drop(a));
  kit.t.wall += RETIRE_AFTER_MS - 1;
  ok(store, entry(store, 'CD', b, 'vertical', 'maintain', { alt: 100 }));
  assert.deepStrictEqual(fileIds(kit), [a, b], 'inside its window it stays');
  assert.equal(store.undo('CD', ['CD'], a).ok, true, 'and its end is undone');
  ok(store, drop(a));
  kit.t.wall += RETIRE_AFTER_MS;
  const u = store.undo('CD', ['CD'], a);
  assert.deepStrictEqual([u.ok, u.refusal?.refusal], [false, 'NOT_UNDOABLE']);
  assert.equal(Object.hasOwn(store.world().flights, a), false);
  assert.deepStrictEqual(fileIds(kit), [b], 'the undo\'s look wrote the world without it');
  assert.deepStrictEqual(store.items(a), []);
  const lines = endedLines(kit);
  assert.deepStrictEqual(lines.map(l => [l.record.id, l.record.life.reason, l.missionId, l.wallAt]), [[a, 'DROPPED', null, kit.t.wall]]);
  assert.deepStrictEqual(kit.make().world(), store.world(), 'a restart reads the same world');
});

test('the world file no longer grows with the session\'s ended flights (R3a I4: PROBE C as a row)', () => {
  const kit = storeKit();
  const store = kit.make();
  for (let n = 0; n < 60; n++) ok(store, drop(ok(store, create('CD', `V${n}`)).cause.subjectId));
  const live = ok(store, create('CD', 'LIVE1')).cause.subjectId;
  const full = fs.statSync(kit.files.world).size;
  kit.t.wall += RETIRE_AFTER_MS;
  ok(store, entry(store, 'CD', live, 'vertical', 'maintain', { alt: 50 }));
  assert.deepStrictEqual(fileIds(kit), [live]);
  assert.equal(kit.worldFile().items.length, 2, 'only the live flight\'s create and entry');
  assert.ok(fs.statSync(kit.files.world).size * 10 < full, 'the file shrank to the live world');
  assert.equal(endedLines(kit).length, 60);
});

test('a flight leaves with the relations no longer in force that name it and their requests; a live one keeps it (R3a I4)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  const c = ok(store, create('CD', 'VIPER13')).cause.subjectId;
  ok(store, follow(a, b));
  ok(store, drop(a));                                                  // its end ends the follow (Q10)
  const rel = Object.values(store.world().relations)[0];
  assert.notEqual(rel.state, 'ISSUED');
  kit.t.wall += RETIRE_AFTER_MS;
  ok(store, entry(store, 'CD', c, 'vertical', 'maintain', { alt: 50 }));
  assert.deepStrictEqual(Object.keys(store.world().flights).sort(), [b, c].sort());
  assert.deepStrictEqual(store.world().relations, {});
  assert.deepStrictEqual(endedLines(kit)[0].relations.map(r => r.id), [rel.id]);
  assert.deepStrictEqual(kit.make().world(), store.world(), 'the file is whole: no relation names a flight it lacks');

  // a JOINED formation is in force: its member, ENDED JOINED (row 19), stays with it (2-1-13)
  const m = ok(store, create('CD', 'VIPER14')).cause.subjectId;
  ok(store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], subjectId: c, relation: 'formation', kind: 'join',
    args: { members: [m], type: 'STANDARD' } });
  assert.equal(store.world().flights[m].life.state, 'ENDED');
  kit.t.wall += 2 * RETIRE_AFTER_MS;
  ok(store, entry(store, 'CD', b, 'vertical', 'maintain', { alt: 60 }));
  assert.equal(store.world().flights[m].life.state, 'ENDED', 'kept while the formation names it');
  assert.deepStrictEqual(kit.make().world(), store.world());
});

test('the item that ends a flight never retires it, so its listeners read the ENDED record (REROUTED, R3a I4)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  kit.t.wall += RETIRE_AFTER_MS;
  const seen = [];
  store.onChange(({ items }) => { for (const it of items) seen.push(store.world().flights[it.cause.subjectId]?.life.state); });
  ok(store, drop(a));
  assert.deepStrictEqual(seen, ['ENDED']);
});

test('a restart counts an ENDED record\'s window from the start; a record the ended log holds leaves at once (R3a I4)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  ok(store, drop(a));
  ok(store, drop(b));
  const before = fs.readFileSync(kit.files.world, 'utf8');
  kit.t.wall += RETIRE_AFTER_MS;
  assert.equal(store.undo('CD', ['CD'], a).ok, false);                 // both retire
  assert.deepStrictEqual(endedLines(kit).map(l => l.record.id), [a, b]);
  fs.writeFileSync(kit.files.world, before);                            // a crash after the ended log, before the world
  const again = kit.make();
  assert.deepStrictEqual(Object.keys(again.world().flights), [], 'the logged records do not come back');
  assert.equal(again.undo('CD', ['CD'], a).refusal?.refusal, 'NOT_UNDOABLE');
  assert.equal(endedLines(kit).length, 2, 'and are not logged twice');

  const k2 = storeKit();
  const s2 = k2.make();
  const c = ok(s2, create('CD', 'VIPER13')).cause.subjectId;
  ok(s2, drop(c));
  k2.t.wall += RETIRE_AFTER_MS;                                         // the end's wall time is not stored
  const restarted = k2.make();
  assert.equal(restarted.undo('CD', ['CD'], c).ok, true, 'undoable up to 15 minutes after the restart, never less');
});

test('the mission reset archives the retired records and rotates flight-ended.jsonl with the history (R3a I4; S6)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  ok(store, drop(a));
  kit.t.wall += RETIRE_AFTER_MS;
  ok(store, entry(store, 'CD', b, 'vertical', 'maintain', { alt: 50 }));
  assert.equal(endedLines(kit).length, 1);
  store.resetForMission('M2');
  const archive = JSON.parse(fs.readFileSync(path.join(kit.files.archive, 'no-mission.json'), 'utf8'));
  assert.deepStrictEqual(archive.records.map(r => [r.id, r.life.reason]), [[a, 'DROPPED'], [b, 'MISSION_RESET']]);
  assert.deepStrictEqual(fs.readdirSync(kit.files.archive).sort(), ['flight-ended-no-mission.jsonl', 'flight-history-no-mission.jsonl',
    'no-mission.json']);
  assert.equal(fs.readFileSync(endedFile(kit), 'utf8'), '');
});

test('flight-ended.jsonl is appended like the history: a torn last line is skipped, the next starts on its own line', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  ok(store, drop(a));
  kit.t.wall += RETIRE_AFTER_MS;
  assert.equal(store.undo('CD', ['CD'], a).ok, false);                 // a retires: one line
  fs.appendFileSync(endedFile(kit), '{"record":{"id":"f9');            // a crash inside the next append
  const again = kit.make();
  ok(again, drop(b));
  kit.t.wall += RETIRE_AFTER_MS;
  assert.equal(again.undo('CD', ['CD'], b).ok, false);
  const text = fs.readFileSync(endedFile(kit), 'utf8').split('\n').filter(Boolean);
  assert.equal(text.length, 3);
  assert.deepStrictEqual(text.flatMap(l => { try { return [JSON.parse(l).record.id]; } catch { return []; } }), [a, b]);
  again.resetForMission('M2');
  const archive = JSON.parse(fs.readFileSync(path.join(kit.files.archive, 'no-mission.json'), 'utf8'));
  assert.deepStrictEqual(archive.records.map(r => [r.id, r.life.reason]), [[a, 'DROPPED'], [b, 'DROPPED']],
    'the archive reads both and skips the torn line');
  assert.ok(kit.logs.some(l => l[1] === 'ended flight lines not read for the archive'));
});
