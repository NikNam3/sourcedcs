// The flight store (STATE-MODEL-PLAN-S2 Task 9; docs/wip/DES-STATE-MODEL.md §5.9, §7; S4, S5, S7, P5; questions.md
// Q27, Q33, Q34, Q35): one apply path that persists and appends history, the undo pick, bindings and view marks
// without an item, the H189 release revert under the H190 grace, and onChange once per item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { storeKit, create, entry, ok, flightNamed, GRACE_MS } from './helpers/flight-store-kit.mjs';
import { INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { undoneSince } = require('../src/flight-runtime/store/undo-pick.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { numberOf } = require('../src/flight-runtime/store/ids.js');

const PLACES = ['LTAG', 'LTAG/05', 'LTAG/05-23', 'LTAG/23'];

test('apply persists and appends history (DES §7; S4; questions.md Q34)', () => {
  const kit = storeKit();
  const store = kit.make();
  const seq0 = store.seq;
  const item = ok(store, create('CD', 'VIPER11'));
  const fl = flightNamed(store, 'VIPER11');
  assert.equal(item.cause.subjectId, fl.id);
  assert.equal(store.seq, seq0 + 1);
  assert.deepStrictEqual(store.items(), [item]);
  assert.deepStrictEqual(store.items(fl.id), [item]);

  const file = kit.worldFile();
  assert.equal(file.v, 1);
  assert.equal(file.persistedWallAt, kit.t.wall);
  assert.equal(file.missionId, null);
  assert.deepStrictEqual(file.records.map(r => r.id), [fl.id, ...PLACES]);
  assert.deepStrictEqual(file.items.map(i => i.id), [item.id]);
  assert.ok(file.ids.next > numberOf(item.id) && file.ids.next > numberOf(fl.id));
  assert.deepStrictEqual(Object.keys(file).sort(), ['ids', 'items', 'missionId', 'outbox', 'persistedWallAt', 'planLinks',
    'records', 'relations', 'requests', 'undoFloors', 'v', 'views']);

  const lines = kit.historyLines();
  assert.deepStrictEqual(lines, [{ ...item, missionId: null, wallAt: kit.t.wall }]);

  // nothing changed: no write (the file keeps its persistedWallAt), no item, no sync step
  kit.t.wall += 1000;
  const text = fs.readFileSync(kit.files.world, 'utf8');
  assert.equal(store.recheck(), null);
  assert.equal(store.bind(fl.id, {}), false);
  assert.equal(fs.readFileSync(kit.files.world, 'utf8'), text);
  assert.equal(store.seq, seq0 + 1);
});

test('refused entry changes nothing but the id counter (S4; the S2 handoff\'s note)', () => {
  const kit = storeKit();
  const store = kit.make();
  const first = ok(store, create('CD', 'VIPER11'));
  const world = store.world();
  const text = fs.readFileSync(kit.files.world, 'utf8');
  const lines = kit.historyLines();
  const seq = store.seq;
  for (const [input, code] of [[create('GC', 'VIPER12'), 'NO_CREATE_GRANT'], [create('CD', 'viper11'), 'CALLSIGN_IN_USE'],
    [entry(store, 'CD', first.cause.subjectId, 'vertical', 'maintain', { alt: 'high' }), 'BAD_ARGS']]) {
    const out = store.apply(input);
    assert.equal(out.ok, false);
    assert.equal(out.refusal.refusal, code, JSON.stringify(out));
  }
  assert.equal(store.world(), world);
  assert.deepStrictEqual(store.items(), [first]);
  assert.equal(fs.readFileSync(kit.files.world, 'utf8'), text);
  assert.deepStrictEqual(kit.historyLines(), lines);
  assert.equal(store.seq, seq);
  // the next ok item draws on: ids only grow
  const next = ok(store, create('CD', 'VIPER12'));
  assert.ok(numberOf(next.id) > numberOf(first.id));
  assert.ok(numberOf(next.cause.subjectId) > numberOf(first.id));
});

test('undo picks the hat\'s last own item on the subject (S7; DES §7; questions.md Q12)', () => {
  const kit = storeKit();
  const store = kit.make();
  const hats = ['CD', 'GC'];
  const made = ok(store, create(hats, 'VIPER11'));
  const f = made.cause.subjectId;
  const alt = ok(store, entry(store, hats, f, 'vertical', 'maintain', { alt: 100 }));
  const hdg = ok(store, entry(store, hats, f, 'lateral', 'heading', { heading: 90 }));
  const undoHdg = store.undo('CD', hats, f);
  assert.equal(undoHdg.ok, true, JSON.stringify(undoHdg));
  assert.deepStrictEqual(undoHdg.item.cause, { undo: hdg.id });
  // another hat's item and a world item on the subject, both newer than `alt`
  ok(store, { ...entry(store, 'GC', f, 'surface', 'taxi', { route: ['A'], holdShort: ['LTAG/05'], field: 'LTAG' }), sessionHats: hats });
  ok(store, { source: 'world', subjectId: f, fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/05' } });
  // skips the undo item, the undone heading, the world item and GC's taxi: the altitude is next
  const undoAlt = store.undo('CD', hats, f);
  assert.equal(undoAlt.ok, true, JSON.stringify(undoAlt));
  assert.deepStrictEqual(undoAlt.item.cause, { undo: alt.id });
  assert.equal(store.world().flights[f].facts.vertical.state, made.changes[0].to.facts.vertical.state);
  // then the create, which the later entries supersede: refused, not skipped for an older one (H95)
  const undoMade = store.undo('CD', hats, f);
  assert.equal(undoMade.refusal.refusal, 'UNDO_SUPERSEDED');
  assert.match(undoMade.refusal.detail, new RegExp(made.id));
  // nothing of the hat on another subject; a hat the session does not hold
  assert.equal(store.undo('CD', hats, 'LTAG/05').refusal.refusal, 'NOT_UNDOABLE');
  assert.equal(store.undo('LC', hats, f).refusal.refusal, 'UNKNOWN_POSITION');
  // GC's own newest item is its taxi
  assert.equal(store.undo('GC', hats, f).refusal.refusal, 'UNDO_SUPERSEDED');
});

test('two undos in a row over one fact: the second undoes the earlier entry; a later real entry still supersedes (H95, H226)', () => {
  const kit = storeKit();
  const store = kit.make();
  const made = ok(store, create('CD', 'VIPER11'));
  const f = made.cause.subjectId;
  const vertical = () => store.world().flights[f].facts.vertical;
  const start = vertical();
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 100 }));
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 120 }));
  assert.equal(store.undo('CD', ['CD'], f).ok, true);
  assert.equal(vertical().values.alt, 100);
  const before = vertical().version;
  const second = store.undo('CD', ['CD'], f);
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.deepStrictEqual({ state: vertical().state, values: vertical().values }, { state: start.state, values: start.values });
  assert.equal(vertical().version, before + 1, 'versions only grow (H226)');
  // only undos and undone items count as nothing since: a real later item on the same fact does not (H95)
  const items = store.items();
  const alt100 = items.find(it => it.changes.some(c => c.to?.values?.alt === 100));
  assert.equal(undoneSince(items, alt100), true);
  const real = { id: 'h999999', cause: { subjectId: f }, source: 'world', changes: [{ ref: alt100.changes[0].ref }] };
  assert.equal(undoneSince([...items, real], alt100), false);
  const elsewhere = { ...real, changes: [{ ref: { type: 'fact', subjectId: f, fact: 'lateral' } }] };
  assert.equal(undoneSince([...items, elsewhere], alt100), true);
});

test('bind and view write no item (S5; questions.md Q27)', () => {
  const kit = storeKit({ roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR } });
  const store = kit.make();
  const f = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const changes = [];
  store.onChange(c => changes.push(c));
  const items = store.items();
  const lines = kit.historyLines().length;
  const seq = store.seq;

  assert.equal(store.bind(f, { track: 't7' }), true);
  assert.deepStrictEqual(store.world().flights[f].bindings, { track: 't7' });
  assert.equal(store.bind(f, { track: 't7' }), false);
  assert.deepStrictEqual(kit.worldFile().records.find(r => r.id === f).bindings, { track: 't7' });
  assert.equal(store.view('INCIRLIK', f, { remarks: 'hot pit', order: 3 }), true);
  assert.deepStrictEqual(store.views(), { INCIRLIK: { [f]: { remarks: 'hot pit', order: 3 } } });
  assert.deepStrictEqual(kit.worldFile().views, store.views());
  assert.equal(store.view('INCIRLIK', f, { remarks: null }), true);
  assert.deepStrictEqual(store.views(), { INCIRLIK: { [f]: { order: 3 } } });
  assert.deepStrictEqual(changes, [
    { items: [], bindings: [f], views: [] },
    { items: [], bindings: [], views: [{ facilityId: 'INCIRLIK', flightId: f }] },
    { items: [], bindings: [], views: [{ facilityId: 'INCIRLIK', flightId: f }] },
  ]);
  assert.deepStrictEqual(store.items(), items);
  assert.equal(kit.historyLines().length, lines);
  assert.equal(store.seq, seq + 3);

  assert.equal(store.view('INCIRLIK', f, { colour: 7 }).refusal, 'BAD_ARGS');
  assert.equal(store.view('INCIRLIK', f, { tint: 'red' }).refusal, 'BAD_ARGS');
  assert.equal(store.view('NOWHERE', f, { order: 1 }).refusal, 'BAD_ARGS');
  assert.equal(store.view('INCIRLIK', 'f999', { order: 1 }).refusal, 'UNKNOWN_SUBJECT');
  // Q27: the control holder's Facility may not dismiss; another Facility may
  const held = store.view('INCIRLIK', f, { dismissed: true });
  assert.deepStrictEqual([held.refusal, held.detail], ['BAD_ARGS', 'you hold control: end it']);
  assert.equal(store.view('CENTER', f, { dismissed: true }), true);
  // an item that gives a Center Position a party reason it did not have clears the Center's dismissal (Q27)
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 50 }));
  assert.equal(store.views().CENTER[f].dismissed, true, 'no new Center party: kept');
  const ident = ok(store, entry(store, 'CTR', f, 'radarId', 'identify'));
  assert.equal(store.views().CENTER, undefined);
  assert.deepStrictEqual(changes.at(-1), { items: [ident], bindings: [], views: [{ facilityId: 'CENTER', flightId: f }] });
  // CTR is a party now (radar identification); dismissed again, a new reason of the same Position clears it too
  assert.equal(store.view('CENTER', f, { dismissed: true }), true);
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 60 }));
  assert.equal(store.views().CENTER[f].dismissed, true, 'the same reasons: kept');
  ok(store, entry(store, 'CD', f, 'frequency', 'send', { mode: 'CONTACT', position: 'CTR' }));
  assert.equal(store.views().CENTER, undefined);
});

test('release revert waits for the grace (H189, H190; P5; questions.md Q33)', () => {
  const kit = storeKit();
  const started = kit.t.wall;
  const store = kit.make();
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  assert.deepStrictEqual(store.staffingChanged(), [], 'AP is staffed: REQUIRED stays');
  kit.staffed.delete('AP');
  kit.t.wall = started + GRACE_MS - 1;
  assert.deepStrictEqual(store.staffingChanged(), [], 'inside the grace: no change');
  assert.equal(store.world().places['LTAG/05'].facts.releaseSwitch.state, 'REQUIRED');
  const before = store.items().length;
  kit.t.wall = started + GRACE_MS;
  const done = store.staffingChanged();
  assert.equal(done.length, 1);
  assert.deepStrictEqual([done[0].source, done[0].hat, done[0].cause],
    ['world', null, { subjectId: 'LTAG/05', fact: 'releaseSwitch', kind: 'revert' }]);
  assert.equal(store.world().places['LTAG/05'].facts.releaseSwitch.state, 'AUTO');
  assert.equal(store.items().length, before + 1);
  assert.equal(kit.historyLines().at(-1).id, done[0].id);
  assert.deepStrictEqual(store.staffingChanged(), [], 'idempotent: nothing REQUIRED is left');
});

test('onChange fires once per item', () => {
  const kit = storeKit();
  const store = kit.make();
  const seen = [];
  const off = store.onChange(c => seen.push(c));
  const a = ok(store, create('CD', 'VIPER11'));
  const f = a.cause.subjectId;
  assert.equal(store.apply(create('GC', 'VIPER12')).ok, false);
  assert.equal(store.recheck(), null);
  const b = ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 100 }));
  const u = store.undo('CD', ['CD'], f);
  assert.deepStrictEqual(seen, [{ items: [a], bindings: [], views: [] }, { items: [b], bindings: [], views: [] },
    { items: [u.item], bindings: [], views: [] }]);
  off();
  ok(store, create('CD', 'VIPER12'));
  assert.equal(seen.length, 3);
});

test('the beacon allocator follows the world (questions.md Q35; ADR 0175 §7)', () => {
  const kit = storeKit();
  const store = kit.make();
  const f = ok(store, create('CD', 'VIPER11', { beacon: '4123' })).cause.subjectId;
  const g = ok(store, create('CD', 'VFR1', { rules: 'VFR', beacon: '1200' })).cause.subjectId;
  assert.equal(kit.codeAllocator.holderOf('4123'), f);
  assert.equal(kit.codeAllocator.holderOf('1200'), null, 'a shared code is nobody\'s');
  ok(store, entry(store, 'CD', f, 'clearance', 'clear', { asFiled: true, code: '4567' }));
  assert.deepStrictEqual([kit.codeAllocator.holderOf('4567'), kit.codeAllocator.holderOf('4123')], [f, null]);
  ok(store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: f, reason: 'DROPPED' } });
  assert.equal(kit.codeAllocator.holderOf('4567'), null);
  assert.ok(g);
});

test('the world file keeps the last 50 items per ACTIVE subject, an ended flight its ending item (questions.md Q34)', () => {
  const kit = storeKit();
  const store = kit.make();
  const f = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const g = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  for (let alt = 10; alt < 65; alt++) ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt }));
  assert.equal(store.items(f).length, 50);
  assert.equal(store.items(f).at(-1).changes[0].to.values.alt, 64);
  ok(store, entry(store, 'CD', g, 'vertical', 'maintain', { alt: 100 }));
  const drop = ok(store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: g, reason: 'DROPPED' } });
  assert.deepStrictEqual(store.items(g), [drop]);
  assert.deepStrictEqual(kit.worldFile().items, store.items());
  assert.equal(kit.historyLines().length, 2 + 55 + 2, 'the audit keeps every item');
  // the end stays undoable (S7; Q42 "undo covers a slip")
  assert.equal(store.undo('CD', ['CD'], g).ok, true);
  assert.equal(store.world().flights[g].life.state, 'ACTIVE');
});

const follow = (a, b) => ({ source: 'controller', hat: 'CD', sessionHats: ['CD'], subjectId: a, relation: 'follow', kind: 'issue',
  args: { traffic: b } });
const drop = (f) => ({ source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: f, reason: 'DROPPED' } });

test('an item kept only through another subject does not surface to the undo pick (S7; mid-review R2 M5)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  const x = ok(store, follow(a, b));                                   // touches a and b
  const y = ok(store, entry(store, 'CD', a, 'vertical', 'maintain', { alt: 100 }));   // touches a only
  for (let i = 0; i < 26; i++) {                                       // 52 newer items on a, none of them undoable
    ok(store, entry(store, 'CD', a, 'vertical', 'maintain', { alt: 200 + i }));
    assert.equal(store.undo('CD', ['CD'], a).ok, true);
  }
  assert.ok(!store.items().some(i => i.id === y.id), 'y left a\'s window and the file');
  assert.ok(store.items().some(i => i.id === x.id), 'x stays through b');
  const u = store.undo('CD', ['CD'], a);
  assert.equal(u.ok, false);
  assert.equal(u.refusal.refusal, 'NOT_UNDOABLE');
  // the floor is persisted: a restart answers the same
  assert.equal(kit.make().undo('CD', ['CD'], a).refusal?.refusal, 'NOT_UNDOABLE');
});

test('an undone end does not take back what the end dropped from the window (S7; Q42; mid-review R2 M5)', () => {
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  ok(store, follow(a, b));                                             // kept through b
  ok(store, entry(store, 'CD', a, 'vertical', 'maintain', { alt: 100 }));   // a's only: dropped at the end
  const end = ok(store, drop(a));
  assert.deepStrictEqual(store.items(a).filter(i => i.cause.subjectId === a && i.source === 'controller').map(i => i.id).at(-1), end.id);
  const back = store.undo('CD', ['CD'], a);
  assert.equal(back.ok, true, 'the end itself is undoable');
  assert.equal(store.world().flights[a].life.state, 'ACTIVE');
  const again = store.undo('CD', ['CD'], a);
  assert.equal(again.refusal?.refusal, 'NOT_UNDOABLE', 'never the follow, older than the dropped maintain');
});

test('an ended flight keeps its ending item when a later item touches it (Q42; mid-review R2 M5)', () => {
  const { retain, undoCounts } = require('../src/flight-runtime/store/retention.js');
  const life = (id, state) => ({ ref: { type: 'life', subjectId: id }, from: { state: 'ACTIVE' }, to: { state } });
  const item = (n, cause, changes) => ({ id: `h${n}`, at: n, source: 'controller', hat: 'CD', cause, changes });
  const endItem = item(3, { subjectId: 'f1', kind: 'end', reason: 'DROPPED' }, [life('f1', 'ENDED')]);
  // a later item of another flight's that names f1 among a relation's parties
  const later = item(4, { subjectId: 'f2', relation: 'marsa', kind: 'end' }, [{ ref: { type: 'relation', id: 'rel5' },
    from: { parties: [{ role: 'a', flightId: 'f1' }, { role: 'b', flightId: 'f2' }] }, to: null }]);
  const world = { places: {}, flights: { f1: { id: 'f1', life: { state: 'ENDED' } }, f2: { id: 'f2', life: { state: 'ACTIVE' } } } };
  const { items, floors } = retain([endItem, later], world, {});
  assert.deepStrictEqual(items.map(i => i.id), ['h3', 'h4']);
  assert.deepStrictEqual(floors, { f1: 4 });
  const counts = undoCounts(items, world, floors, 'f1');
  assert.deepStrictEqual([counts(endItem), counts(later)], [true, false]);
});

test('items(subjectId) reads the store\'s subject index: always what a scan of the kept items finds (end review R3a M1)', () => {
  const { subjectsOf } = require('../src/flight-runtime/store/retention.js');
  const kit = storeKit();
  const store = kit.make();
  const a = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  const b = ok(store, create('CD', 'VIPER12')).cause.subjectId;
  ok(store, follow(a, b));                                             // one item, two subjects
  for (let alt = 10; alt < 65; alt++) ok(store, entry(store, 'CD', a, 'vertical', 'maintain', { alt }));   // a's window drops
  assert.equal(store.undo('CD', ['CD'], a).ok, true);
  ok(store, entry(store, 'AP', 'LTAG/05', 'releaseSwitch', 'set', { mode: 'REQUIRED' }));
  ok(store, drop(b));
  const scan = (s, id) => s.items().filter(it => subjectsOf(it).has(id)).map(it => it.id);
  const check = (s) => {
    for (const id of [a, b, 'LTAG/05', 'f999']) assert.deepStrictEqual(s.items(id).map(it => it.id), scan(s, id), id);
  };
  check(store);
  assert.equal(store.items(a).length, 50);
  check(kit.make());                                                    // a restart builds it from the file
  store.resetForMission('M2');
  check(store);
  assert.deepStrictEqual(store.items(a), []);
});
