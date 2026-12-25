// Several actions on one line (docs/wip/STRIP-LINE.md, H290): split by the grammar, applied left to right on the engine,
// all or nothing, one history item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx, undoStep, contentOf } from './helpers/flight-engine-world.mjs';
import { fixtureCtx, twoFieldLookups } from './helpers/flight-lookups.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { foldLine } = require('../src/flight/line/fold.js');
const { enterLine } = require('../src/flight/line/index.js');
const { isRefusal } = require('../src/flight/refusal.js');

const held = (holder, over = {}) => engineWorld({ f1: { control: ['HELD', { holder }], surface: ['AIRBORNE'], ...over } });
const parked = (holder) => held(holder, { surface: ['PARKED'] });
const versions = (world, id = 'f1') => ({ relations: Object.fromEntries(Object.values(world.relations).map(r => [r.id, r.version])),
  facts: Object.fromEntries(Object.entries((world.flights[id] ?? world.places[id]).facts).map(([k, f]) => [k, f.version])) });

function enter(world, hats, text, { ctx = engineCtx(), basedOn = versions(world), subjectId = 'f1', anyHat = true } = {}) {
  return enterLine(deepFreeze(world), deepFreeze({ hat: hats[0], sessionHats: hats, subjectId, text, basedOn, anyHat }), ctx);
}
function ok(world, hats, text, opts) {
  const got = enter(world, hats, text, opts);
  if (isRefusal(got)) assert.fail(`${text}: ${JSON.stringify(got)}`);
  return got;
}
const f1 = (got) => got.world.flights.f1.facts;
const actions = (world, hats, text, ctx = engineCtx()) => {
  const got = foldLine(world, { hat: hats[0], sessionHats: hats, subjectId: 'f1', text, basedOn: null, anyHat: true }, ctx);
  return got.refusal ? got.refusal : got.steps.map(s => s.words.join(' '));
};

test('an action ends where the grammar ends it: whatever is one command alone stays one', () => {
  for (const [hat, world, text] of [
    ['AP', held('AP'), 'L090 060|S210'], ['AP', held('AP'), 'L090|ILS 05 030'], ['AP', held('AP'), 'KEMER|240|S250+'],
    ['AP', held('AP'), 'H KEMER N 10NM EFC 0030|060'], ['AP', held('AP'), 'VIA KEMER TARSU|L090 060'], ['AP', held('AP'), '240|120 @KEMER|LC'],
    ['LC', held('LC'), 'GA|030|L090|AP'], ['LC', held('LC'), 'LD 05|S180'],
    ['CD', parked('CD'), 'C|SID 060|E 240 10M|GC'], ['GC', parked('GC'), 'T A B 05|LC'], ['GC', parked('GC'), 'T A B 05|240'],
  ]) assert.deepStrictEqual(actions(world, [hat], text.replaceAll('|', ' ')), text.split('|'), text);
});

test('a line is one history item: each thing once, from before the line to after it; its undo takes all back', () => {
  const w = held('AP');
  const ctx = engineCtx();
  const got = ok(w, ['AP'], 'L090 060 S210 120 @KEMER', { ctx });
  assert.equal(f1(got).lateral.values.heading, 90);
  assert.deepStrictEqual([f1(got).vertical.values.alt, f1(got).vertical.version], [60, 2]);
  assert.equal(f1(got).speed.values.kt, 210);
  assert.deepStrictEqual(got.item.changes.map(c => [c.ref.fact, c.from.version, c.to.version]), [['lateral', 0, 1], ['vertical', 0, 2], ['speed', 0, 1]]);
  for (const c of got.item.changes) assert.deepStrictEqual(c.to, f1(got)[c.ref.fact]);
  assert.deepStrictEqual(got.item.cause, { subjectId: 'f1', line: [{ subjectId: 'f1', fact: 'lateral', kind: 'heading' },
    { subjectId: 'f1', fact: 'speed', kind: 'assign' }, { subjectId: 'f1', fact: 'vertical', kind: 'restrict' }] });
  assert.deepStrictEqual([got.item.hat, got.item.source], ['AP', 'controller']);
  assert.deepStrictEqual(contentOf(undoStep(got.world, got.item, 'AP', ctx).world), contentOf(w));
});

test('one action is the item it always was', () => {
  const got = ok(held('AP'), ['AP'], 'L090 060');
  assert.deepStrictEqual(got.item.cause, { subjectId: 'f1', fact: 'lateral', kind: 'heading' });
});

test('all or nothing: the refusal names the action, the world it was given is as it was', () => {
  const w = held('AP');
  const before = structuredClone(w);
  const no = (text, code, action, detail) => {
    const got = enter(w, ['AP'], text);
    assert.deepStrictEqual([got.refusal, got.action], [code, action], `${text}: ${JSON.stringify(got)}`);
    if (detail) assert.match(got.detail, detail, text);
  };
  no('L090 060 TO 05', 'NOT_WRITER', 'TO 05');
  no('S210 FOO', 'UNKNOWN_TOKEN', undefined, /^FOO$/);
  no('S210 E', 'BAD_ARGS', 'E', /missing altitude/);
  no('S210 HFR 240 060', 'BAD_ARGS', 'HFR', /expected delay/);
  // Review focus 1: what is wrong with the command, not that its rest is none
  no('060 H KEMER EFC 2560', 'BAD_ARGS', 'H KEMER', /EFC needs a time, not 2560/);
  no('VIA KEMER TYPO 240', 'UNKNOWN_FIX', 'VIA KEMER', /^TYPO$/);
  no('FOO', 'UNKNOWN_TOKEN', undefined);
  no('TO 05', 'NOT_WRITER', undefined);
  assert.equal(enter(w, ['AP'], '  ').refusal, 'BAD_ARGS');
  assert.deepStrictEqual(w, before);
});

test('no action wipes out an earlier one of the line', () => {
  for (const [text, said] of [['S210 S250', 'S250 replaces S210'], ['S210 X S', 'X S replaces S210'], ['ILS 05 L090', 'L090 replaces ILS 05'],
    ['KEMER L090', 'L090 replaces KEMER'], ['L090 KEMER', 'KEMER replaces L090'], ['060 S210 240', '240 replaces 060'],
    ['L090 060 240', '240 replaces L090 060'], ['060 SID', 'SID replaces 060'], ['120 @KEMER 100 @KEMER', '100 @KEMER replaces 120 @KEMER'],
    ['E 240 E 300', 'E 300 replaces E 240']]) {
    const got = enter(held('AP'), ['AP'], text);
    assert.deepStrictEqual([got.refusal, `${got.action} replaces ${got.detail}`], ['REPLACES_EARLIER', said], `${text}: ${JSON.stringify(got)}`);
  }
  const at060 = held('AP', { vertical: ['ASSIGNED', { alt: 60 }, 4] });
  assert.equal(enter(at060, ['AP'], '060 240').refusal, 'REPLACES_EARLIER', 'also when the first said what stands');
  assert.equal(enter(held('LC'), ['LC'], 'LD 05 TG 05').refusal, 'REPLACES_EARLIER');
  assert.equal(enter(held('AP'), ['AP'], 'LC PAR').refusal, 'REPLACES_EARLIER');
});

test('what leads to the later instruction is no contradiction (5-9-1, 5-9-4, 4-8-1, 4-6-1, 4-8-12)', () => {
  for (const text of ['L090 ILS 05 030 S180 LC', 'RH ILS 05', 'KEMER ILS 05', 'KEMER H KEMER N NDE', 'ILS 05 CO RWY HDG 030', 'VIA KEMER TARSU L090',
    '060 E 240', '120 @KEMER 100 @TARSU']) ok(held('AP'), ['AP'], text);
});

test('what follows from an action is not said by it: the controller may say otherwise behind it', () => {
  const ILS05 = { type: 'ILS', start: null, joins: null, runwayEnd: 'LTAG/05', straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null };
  const final = held('LC', { lateral: ['APPROACH_CLEARED', { approach: ILS05 }] });
  const around = f1(ok(final, ['LC'], 'GA 030 L090 AP'));   // a missed approach unless told otherwise (P/CG GO AROUND)
  assert.deepStrictEqual([around.pattern.state, around.lateral.values.heading, around.vertical.values.alt], ['GO_AROUND', 90, 30]);
  const at240 = held('AP', { vertical: ['ASSIGNED', { alt: 240 }, 4] });
  assert.equal(f1(ok(at240, ['AP'], 'E 240 10M 060')).vertical.values.alt, 60, 'E 240 did not assign the 240 that stands');
  const crossing = ok(held('AP'), ['AP'], '120 @KEMER').world;
  assert.equal(f1(ok(crossing, ['AP'], '120 @KEMER 060')).vertical.values.crossings.length, 1, 'said again as it stands, still said');
});

test('said in one line is said together: crossing and altitude in either order, a speed with an approach (4-5-7, 5-7-1 e)', () => {
  const KEMER = [{ fix: 'KEMER', alt: 120, mode: 'AT' }];
  for (const text of ['120 @KEMER 060', '060 120 @KEMER', '120 @KEMER L090 060']) {
    const { vertical } = f1(ok(held('AP'), ['AP'], text));
    assert.deepStrictEqual([vertical.values.alt, vertical.values.crossings], [60, KEMER], text);
  }
  const older = held('AP', { vertical: ['ASSIGNED', { alt: 200, crossings: [{ fix: 'TARSU', alt: 150, mode: 'AT' }] }, 3] });
  assert.deepStrictEqual(f1(ok(older, ['AP'], '120 @KEMER 060')).vertical.values.crossings, KEMER, 'one from before the line goes (4-3-2 e)');
  assert.equal(f1(ok(held('AP'), ['AP'], 'S180 ILS 05')).speed.values.kt, 180);
  const fast = held('AP', { speed: ['ASSIGNED', { kt: 250, mach: null, mod: null }, 1] });
  assert.equal(f1(ok(fast, ['AP'], 'L090 ILS 05')).speed.state, 'NONE', 'one from before the line goes (5-7-1 e)');
});

test('left to right: an action behind the handoff needs the receiver; CW at the end is for every action', () => {
  const got = enter(held('AP'), ['AP'], 'LC 240');
  assert.deepStrictEqual([got.refusal, got.by, got.action], ['RECEIVER_APPROVAL_NEEDED', 'LC', '240']);
  assert.equal(f1(ok(held('AP'), ['AP'], '240 LC')).vertical.values.alt, 240);
  const line = ok(held('AP'), ['AP'], 'LC 240 S210 CW LC');
  assert.deepStrictEqual([f1(line).vertical.values.alt, f1(line).speed.values.kt], [240, 210]);
});

test('stale: an action is based on what the controller read, or on what the line itself wrote (Review focus 3)', () => {
  const read = versions(held('AP'));
  const changed = held('AP', { speed: ['ASSIGNED', { kt: 250, mach: null, mod: null }, 1] });
  const got = enter(changed, ['AP'], 'L090 060 S210', { basedOn: read });
  assert.deepStrictEqual([got.refusal, got.action], ['STALE_FACT', 'S210']);
  ok(changed, ['AP'], 'L090 060 120 @KEMER', { basedOn: read });
  const hidden = enter(changed, ['AP'], 'ILS 05 S180', { basedOn: read });
  assert.deepStrictEqual([hidden.refusal, hidden.action], ['STALE_FACT', 'S180'], 'the approach\'s own effect on the speed hides no change');
  const lost = enter(held('AP'), ['AP'], '060', { basedOn: { facts: {}, relations: {} } });
  assert.deepStrictEqual([lost.refusal, lost.detail], ['BAD_ARGS', 'basedOn names no version of vertical']);
  const apart = held('AP');
  apart.relations.rel1 = { id: 'rel1', kind: 'marsa', state: 'RECORDED', version: 0, values: {},
    parties: ['f1', 'f2'].map((flightId, i) => ({ role: 'participant', flightId, order: i + 1 })) };
  assert.equal(enter(apart, ['AP'], 'X MARSA', { basedOn: read }).refusal, 'STALE_FACT', 'a relation made since is a change not read');
});

test('each action is made as the own hat that may; alone, only when asked to', () => {
  const w = parked('GC');
  const got = ok(w, ['GC', 'LC'], 'T A B 05 LC W 05');
  assert.equal(f1(got).surface.state, 'LUAW');
  assert.equal(got.item.hat, 'GC', 'the first action\'s');
  const short = held('GC', { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['RELEASED', {}] });
  assert.equal(enter(short, ['GC'], 'W 05').by, 'LC');
  assert.equal(ok(short, ['GC', 'LC'], 'W 05').item.hat, 'LC');
  assert.equal(enter(short, ['GC', 'LC'], 'W 05', { anyHat: false }).refusal, 'NOT_WRITER');
});

test('a choice inside a line says what was done before it and what is left', () => {
  const ctx = fixtureCtx({ lookups: twoFieldLookups({ fieldsOf: () => ['LTAG', 'LTAN'] }), now: 1000, nextId: (p) => `${p}900` });
  const got = enter(held('AP'), ['AP'], 'L090 060 ILS 05 030 CW LC', { ctx });
  assert.deepStrictEqual([got.refusal, got.before, got.rest], ['CHOOSE', 'L090 060', 'ILS 05 030 CW LC']);
  assert.deepStrictEqual(got.candidates, ['LTAG/05', 'LTAN/05']);
});

test('a runway takes one command a line', () => {
  const w = held('AP');
  assert.equal(ok(w, ['AP'], 'HFR', { subjectId: 'LTAG/05', basedOn: versions(w, 'LTAG/05') }).world.places['LTAG/05'].facts.releaseSwitch.state, 'REQUIRED');
  assert.ok(isRefusal(enter(w, ['AP'], 'HFR X HFR', { subjectId: 'LTAG/05', basedOn: versions(w, 'LTAG/05') })));
});
