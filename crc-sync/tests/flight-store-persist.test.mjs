// flight-world.json (STATE-MODEL-PLAN-S2 Task 9; Review Focus 1; ADR 0095 strict start-up): a restart reads back the
// same world; a file it cannot read stops start-up naming the file and the reason, and nothing is written over it; the
// write is atomic; the places follow the facility files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { storeKit, directoryOf, create, entry, ok } from './helpers/flight-store-kit.mjs';

const require = createRequire(import.meta.url);
const { FlightFileError } = require('../src/flight-runtime/store/persist.js');
const { openRequest } = require('../src/flight/requests.js');
const { numberOf } = require('../src/flight-runtime/store/ids.js');
const { createDirectory } = require('../src/facility/directory.js');

/** A store with one flight carrying a binding, a view mark, an open handoff request, an outbox entry and a plan link. */
function busyStore(kit) {
  const store = kit.make();
  const f = ok(store, create('CD', 'VIPER11', { beacon: '4123' })).cause.subjectId;
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 100 }));
  ok(store, entry(store, 'CD', f, 'control', 'offer', { to: 'GC' }));
  ok(store, entry(store, 'AP', 'LTAG/23', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  store.bind(f, { track: 't7' });
  store.view('INCIRLIK', f, { order: 2, colour: 'amber' });
  store.outbox.add({ planId: '17', status: 'active', at: 1_000_000 });
  store.planLinks.set('17', { flightId: f, noted: null, acked: null, rerouted: false, consumed: false });
  return { store, f };
}

test('round trip: write, a new store, the same world (DES §5.9)', () => {
  const kit = storeKit();
  const { store, f } = busyStore(kit);
  assert.equal(Object.keys(store.world().requests).length, 1);
  const again = kit.make();
  assert.deepStrictEqual(again.world(), store.world());
  assert.deepStrictEqual(again.items(), store.items());
  assert.deepStrictEqual(again.views(), store.views());
  assert.deepStrictEqual(again.outbox.list(), store.outbox.list());
  assert.deepStrictEqual(again.planLinks.list(), store.planLinks.list());
  assert.equal(again.missionId, store.missionId);
  // the counter goes on where it was: the next id is new
  const next = ok(again, create('CD', 'VIPER12'));
  assert.equal(Object.hasOwn(store.world().flights, next.cause.subjectId), false);
  assert.ok(!store.items().some(i => i.id === next.id));
  // the undo pick reads the kept items after the restart
  assert.equal(again.undo('CD', ['CD'], f).ok, true);
});

/** Each case edits a good file; the store must refuse it naming flight-world.json, and leave the file as it was. */
const CASES = [
  ['a newer fact v', (j) => { j.records[0].facts.vertical.v = 99; }, /vertical: stored version 99 is newer/],
  ['an unknown request key', (j) => { j.requests[0].urgent = true; }, /requests\[0\] r\d+: unknown key urgent/],
  ['an unknown relation kind', (j, f) => {
    j.relations.push({ v: 1, id: 'rel1', kind: 'telepathy', state: 'ON', parties: [{ role: 'x', flightId: f }], values: {}, version: 0 });
  }, /relations\[0\] rel1: unknown relation kind "telepathy"/],
  ['a newer file v', (j) => { j.v = 2; }, /version 2 is newer than this crc-sync's 1/],
  ['an unknown top key', (j) => { j.board = {}; }, /unknown key board/],
  ['an item ref of an unknown type', (j) => { j.items[0].changes[0].ref.type = 'strip'; }, /items\[0\] h\d+: change 0: unknown ref type "strip"/],
  ['an id at or above ids.next', (j) => { j.ids.next = 2; }, /at or above ids.next 2/],
  ['a request on a subject the file lacks', (j) => { j.requests[0].subjectId = 'f900'; }, /subject f900 is not a record/],
  ['a view mark of an unknown Facility', (j, f) => { j.views.NOWHERE = { [f]: { order: 1 } }; }, /views name the Facility NOWHERE/],
  ['an outbox entry with a stray key (Task 11)', (j) => { j.outbox[0].op = 'status'; }, /outbox\[0\] o\d+: unknown key op/],
  ['an outbox entry of an unknown status', (j) => { j.outbox[0].status = 'ACTIVE'; }, /outbox\[0\] o\d+: status "ACTIVE" is not one of active closed cancelled purged/],
  ['an outbox entry without a plan id', (j) => { j.outbox[0].planId = 17; }, /outbox\[0\] o\d+: planId is a SOT plan id/],
  ['a bad plan link', (j) => { j.planLinks['17'].consumed = 'yes'; }, /planLinks.17: rerouted and consumed are booleans/],
  ['items out of order', (j) => { j.items.reverse(); }, /items\[1\] h\d+: not after h\d+ \(items are oldest first\)/],
  ['a cause of no shape', (j) => { j.items[0].cause = { subjectId: j.items[0].cause.subjectId, kind: 'maintain' }; },
    /items\[0\] h\d+: cause: an input's cause names its fact or relation/],
  ['a cause with a stray key', (j) => { j.items[1].cause.extra = 1; }, /items\[1\] h\d+: cause: unknown key extra/],
  ['an undo of a later item', (j) => { j.items[0].cause = { undo: j.items[1].id }; }, /cause: undo h\d+ is not older than the item/],
  ['a trigger cause with a key', (j) => { j.items[0].cause = { kind: 'trigger', why: 'x' }; }, /cause: unknown key why/],
  ['a line of one action', (j) => { j.items[0].cause = { subjectId: 'f1', line: [j.items[1].cause] }; }, /cause: line is two actions or more/],
  ['a line action of no shape', (j) => { j.items[0].cause = { subjectId: 'f1', line: [j.items[1].cause, { kind: 'trigger' }] }; }, /cause: line\[1\]: an action names its subject and its fact or relation/],
  ['an end without a reason', (j) => { j.items[0].cause = { subjectId: 'f1', kind: 'end' }; }, /cause: missing key reason/],
  ['a plan link at or above ids.next', (j) => { j.planLinks['17'].flightId = `f${j.ids.next}`; }, /f\d+ is at or above ids.next/],
  ['an undo floor on a subject the file lacks', (j) => { j.undoFloors.f900 = 1; }, /undoFloors names f900/],
  ['an undo floor at or above ids.next', (j, f) => { j.undoFloors[f] = j.ids.next; }, /undoFloors.f\d+ \d+ is at or above ids.next/],
];

test('strict read names the file (Review Focus 1; ADR 0095)', () => {
  const kit = storeKit();
  const { f } = busyStore(kit);
  const good = fs.readFileSync(kit.files.world, 'utf8');
  const refuses = (why, text, reason) => {
    fs.writeFileSync(kit.files.world, text);
    assert.throws(() => kit.make(), (e) => {
      assert.ok(e instanceof FlightFileError, `${why}: ${e}`);
      assert.equal(e.file, kit.files.world, why);
      assert.match(e.message, /flight-world\.json/, why);
      assert.match(e.reason, reason, `${why}: ${e.reason}`);
      return true;
    }, why);
    assert.equal(fs.readFileSync(kit.files.world, 'utf8'), text, `${why}: the file is untouched`);
    assert.deepStrictEqual(fs.readdirSync(kit.dir).filter(n => n.endsWith('.tmp')), [], why);
  };
  for (const [why, edit, reason] of CASES) {
    const json = JSON.parse(good);
    edit(json, f);
    refuses(why, JSON.stringify(json), reason);
  }
  refuses('bad JSON', `${good.slice(0, 40)}`, /not JSON/);
  // a request written by openRequest itself loads: the shape check is not over-strict
  const json = JSON.parse(good);
  json.requests.push(openRequest({ id: 'r1', subjectId: f, fact: 'surface', transition: { kind: 'taxi', args: {} }, from: 'GC',
    to: 'LC', basedOnVersion: 0 }));
  fs.writeFileSync(kit.files.world, JSON.stringify(json));
  assert.equal(Object.keys(kit.make().world().requests).length, 2);
  // the answer's and the trigger's causes load too (the five shapes, R2 M7)
  json.items[1].cause = { subjectId: f, answer: 'accept', request: 'r1', fact: 'control', kind: 'offer' };
  json.items[2].cause = { kind: 'trigger' };
  fs.writeFileSync(kit.files.world, JSON.stringify(json));
  assert.equal(kit.make().items().length, json.items.length);
});

test('a line entered before a restart is undone whole after it (H290, Review focus 5)', () => {
  const kit = storeKit();
  const store = kit.make();
  const f = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const facts = Object.fromEntries(Object.entries(store.world().flights[f].facts).map(([k, x]) => [k, x.version]));
  const line = store.enter({ hat: 'CD', sessionHats: ['CD'], subjectId: f, text: '060 E 240 10M', basedOn: { facts, relations: {} }, anyHat: true });
  assert.equal(line.ok, true, JSON.stringify(line));
  const again = kit.make();
  assert.deepStrictEqual(again.items().at(-1), line.item);
  assert.equal(again.undo('CD', ['CD'], f).ok, true);
  const { values } = again.world().flights[f].facts.vertical;
  assert.deepStrictEqual([values.alt, values.expectAlt], [null, null]);
});

test('atomic write leaves no tmp (ADR 0041)', () => {
  const kit = storeKit();
  const { store, f } = busyStore(kit);
  assert.deepStrictEqual(fs.readdirSync(kit.dir).filter(n => n.endsWith('.tmp')), []);
  // a write that fails (the path is now a directory): logged with the file, the tmp removed, the store goes on
  fs.rmSync(kit.files.world);
  fs.mkdirSync(kit.files.world);
  fs.writeFileSync(path.join(kit.files.world, 'keep'), 'x');
  assert.equal(store.bind(f, { track: 't8' }), true);
  assert.deepStrictEqual(fs.readdirSync(kit.dir).filter(n => n.endsWith('.tmp')), []);
  const err = kit.logs.find(l => l[0] === 'error');
  assert.equal(err[1], 'flight world not persisted');
  assert.equal(err[2].file, kit.files.world);
  assert.deepStrictEqual(store.world().flights[f].bindings, { track: 't8' });
});

test('place not in any facility file stops start-up; a new directory place is made initial (DES §5.10)', () => {
  const kit = storeKit({ directory: directoryOf(['incirlik', 'center', 'konya']) });
  const store = kit.make();
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  assert.ok(store.world().places['LTAN/05']);
  const text = fs.readFileSync(kit.files.world, 'utf8');
  assert.throws(() => kit.make({ directory: directoryOf(['incirlik', 'center']) }),
    (e) => e instanceof FlightFileError && e.file === kit.files.world && /place LTAN is not in any facility file/.test(e.reason));
  assert.equal(fs.readFileSync(kit.files.world, 'utf8'), text);
  // a place the file lacks (a field added to a facility file) starts at its initial; the others keep their facts
  const json = JSON.parse(text);
  json.records = json.records.filter(r => r.id !== 'LTAZ/02');
  fs.writeFileSync(kit.files.world, JSON.stringify(json));
  const again = kit.make();
  assert.deepStrictEqual(again.world().places['LTAZ/02'].facts.releaseSwitch, { state: 'AUTO', values: {}, version: 0 });
  assert.equal(again.world().places['LTAG/05'].facts.releaseSwitch.state, 'REQUIRED');
  // a place whose kind differs from the files' stops start-up (no facts, so the record itself is valid: a field's atis
  // fact on a ship is refused by the record check before the merge)
  Object.assign(json.records.find(r => r.id === 'LTAN'), { placeKind: 'ship', facts: {} });
  fs.writeFileSync(kit.files.world, JSON.stringify(json));
  assert.throws(() => kit.make(), (e) => e instanceof FlightFileError && /place LTAN is a ship/.test(e.reason));
});

test('an older world file over a newer history: no id comes back (S4; mid-review R2 I1)', () => {
  const kit = storeKit();
  let store = kit.make();
  ok(store, create('CD', 'VIPER11'));
  const before = fs.readFileSync(kit.files.world, 'utf8');
  const second = ok(store, create('CD', 'VIPER12'));
  fs.writeFileSync(kit.files.world, before);          // the world write of the second item never landed
  store = kit.make();
  const third = ok(store, create('CD', 'VIPER13'));
  assert.notEqual(third.id, second.id, 'item id reused');
  assert.notEqual(third.cause.subjectId, second.cause.subjectId, 'flight id reused');
  const ids = kit.historyLines().map(l => l.id);
  assert.equal(new Set(ids).size, ids.length, `history ids ${ids}`);
  // a torn last line (a crash inside the append) is skipped, and the next line starts on its own
  fs.appendFileSync(kit.files.history, '{"id":"h9999","at":');
  store = kit.make();
  const fourth = ok(store, create('CD', 'VIPER14'));
  assert.ok(numberOf(fourth.id) > numberOf(third.id));
  const lines = fs.readFileSync(kit.files.history, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.at(-2), '{"id":"h9999","at":', 'the torn line stays as it was');
  assert.equal(JSON.parse(lines.at(-1)).id, fourth.id);
});

test('the world is persisted before the history line (S4; mid-review R2 I1)', (t) => {
  const kit = storeKit();
  const store = kit.make();
  // at the moment of the append the world file already holds the item: a kill between the two loses an audit line,
  // never an id
  const seen = [];
  const append = fs.appendFileSync;
  t.after(() => { fs.appendFileSync = append; });
  fs.appendFileSync = (file, text) => {
    if (file === kit.files.history) seen.push([JSON.parse(text).id, kit.worldFile().items.map(i => i.id)]);
    return append(file, text);
  };
  const item = ok(store, create('CD', 'VIPER11'));
  assert.deepStrictEqual(seen, [[item.id, [item.id]]]);
});

test('a PAR end carries parApproach: added at start, set by the PAR, read back; a stored one on an end without a PAR stops start-up (ADR 0190)', () => {
  const withPar = (ends) => {
    const config = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures/facility-s2/efsp-facility-incirlik.json'), 'utf8'));
    for (const e of ends) config.fields.LTAG.runways[0].ends[e].par = { tdzeFt: null, tchFt: 50, dhFt: 200, angleDeg: 3 };
    return createDirectory([{ config }]);
  };
  const kit = storeKit({ directory: directoryOf(['incirlik']) });
  ok(kit.make(), create('CD', 'VIPER11'));   // a world file without the fact
  const store = kit.make({ directory: withPar(['05', '23']) });
  assert.deepStrictEqual(store.world().places['LTAG/05'].facts.parApproach,
    { state: 'DEFAULTS', values: { tdzeFt: null, tchFt: null, dhFt: null, gpaDeg: null }, version: 0 });
  ok(store, entry(store, 'PAR', 'LTAG/05', 'parApproach', 'set', { field: 'gpaDeg', value: 3.06 }));
  const again = kit.make({ directory: withPar(['05', '23']) });
  assert.equal(again.world().places['LTAG/05'].facts.parApproach.values.gpaDeg, 3.06);
  again.resetForMission('M2');
  assert.equal(again.world().places['LTAG/05'].facts.parApproach.state, 'DEFAULTS', 'a mission load gives the file\'s values back (Q4)');
  assert.throws(() => kit.make({ directory: withPar(['23']) }),
    (e) => e instanceof FlightFileError && /place LTAG\/05 carries the fact parApproach/.test(e.reason));
});

test('kept items of an older crc-sync: an undo writes its facts back in today\'s shape, and the next start reads them', () => {
  const kit = storeKit();
  const store = kit.make();
  const f = ok(store, create('CD', 'VIPER11', { beacon: '4123' })).cause.subjectId;
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 100 }));
  ok(store, entry(store, 'CD', f, 'speed', 'assign', { kt: 250 }));
  const json = JSON.parse(fs.readFileSync(kit.files.world, 'utf8'));
  // as version 1 wrote them: without the keys that came later
  const older = { speed: ['untilFinalNm'], surface: ['crossing', 'held'], lateral: [] };
  let made = 0;
  const strip = (facts) => { for (const [name, keys] of Object.entries(older)) for (const k of keys) if (facts?.[name] && k in facts[name].values) { delete facts[name].values[k]; made += 1; } };
  for (const r of json.records) { strip(r.facts); for (const name of Object.keys(older)) if (r.facts[name]) r.facts[name].v = 1; }
  // the last item changed the speed from 210 knots
  const last = json.items.at(-1).changes.find(c => c.ref.fact === 'speed');
  last.from = { ...structuredClone(last.to), values: { ...last.to.values, kt: 210 }, version: last.from.version };
  strip({ speed: last.from });
  strip({ speed: last.to });
  for (const it of json.items) for (const c of it.changes) for (const side of ['from', 'to']) if (c.ref.type === 'record') strip(c[side]?.facts);
  assert.ok(made > 0);
  fs.writeFileSync(kit.files.world, JSON.stringify(json));
  const again = kit.make();
  const change = again.items().at(-1).changes.find(c => c.ref.fact === 'speed');
  assert.equal(change.from.values.untilFinalNm, null);
  assert.equal(again.undo('CD', ['CD'], f).ok, true);
  assert.deepStrictEqual(kit.make().world(), again.world());
});
