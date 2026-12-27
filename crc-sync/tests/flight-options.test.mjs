// Field descriptions per flight and hat, and their diffs (STATE-MODEL-PLAN-S2 Task 6; docs/wip/DES-STATE-MODEL.md §5.7,
// H197; questions.md Q29). optionsFor answers, per fact, whether the hat may write it (authority.js `may`, probed per
// controller kind), why not, its shape and the tokens that route typed text to it, and the open requests addressed to
// the hat. diffOptions names only what changed between two maps `{ [subjectId]: { [hat]: Options } }`. Each test names
// its cite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { authorityWorld, request, held, agreed } from './helpers/flight-authority-world.mjs';
import { fixtureCtx, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { optionsFor } = require('../src/flight/options.js');
const { diffOptions } = require('../src/flight/options-diff.js');
const { SHAPES } = require('../src/flight/options-shape.js');
const { tokensFor, parseEntry } = require('../src/flight/grammar/index.js');
const { oldestFor } = require('../src/flight/requests.js');
const { apply } = require('../src/flight/engine/apply.js');
const { isRefusal } = require('../src/flight/refusal.js');
const { FLIGHT_FACTS, PLACE_FACTS, SHIP_AIRCRAFT_FACTS } = require('../src/flight/facts/index.js');

const AP_LC = INCIRLIK_ROUTES.find(r => r.from === 'AP' && r.to === 'LC' && !r.when);

/** The options of `subjectId` for `hat` (a session holding only that hat) over a frozen world. */
function opts(world, subjectId, hat, sessionHats = [hat]) {
  const w = deepFreeze(world);
  return optionsFor(w, subjectId, hat, sessionHats, deepFreeze(fixtureCtx({ world: w })));
}

/** `text` typed by `hat` on `subjectId` and applied: the new world. */
function typed(world, hat, subjectId, text) {
  const ctx = fixtureCtx({ world, now: 1000 });
  const parsed = parseEntry(text, { ...ctx, subjectId, hat });
  assert.ok(!isRefusal(parsed), `${text}: ${JSON.stringify(parsed)}`);
  const version = world.flights[subjectId].facts[parsed.fact].version;
  const out = apply(deepFreeze(world), deepFreeze({ source: 'controller', hat, sessionHats: [hat], subjectId, ...parsed,
    basedOnVersion: version }), ctx);
  assert.ok(!isRefusal(out), `${text}: ${JSON.stringify(out)}`);
  return out.world;
}

test('the holder may write vertical (DES §5.7; §5.6 controlHolder)', () => {
  const world = authorityWorld({ f1: { control: held('AP') } });
  const o = opts(world, 'f1', 'AP');
  assert.deepStrictEqual(o.vertical, { fact: 'vertical', writable: true, shape: 'range', range: [0, 600],
    tokens: tokensFor('vertical'), version: 0 });
  assert.equal(o.speed.writable, true);
  assert.equal(o.speed.shape, 'range');
  assert.equal(o.lateral.shape, 'text');
  assert.equal(o.clearance.shape, 'text');
  assert.deepStrictEqual(o.requests, []);
});

test('another hat sees why not (DES §5.7 reason; §5.6)', () => {
  const world = authorityWorld({ f1: { control: held('AP') } });
  const o = opts(world, 'f1', 'LC');
  assert.equal(o.vertical.writable, false);
  assert.equal(o.vertical.reason, 'AP holds control');
  assert.equal(o.speed.reason, 'AP holds control');
  // emergency is anyone's (10-2-5 a 2): writable, no reason
  assert.equal(o.emergency.writable, true);
  assert.equal(Object.hasOwn(o.emergency, 'reason'), false);
  // nobody holds control: said as such (H213)
  assert.equal(opts(authorityWorld(), 'f1', 'LC').vertical.reason, 'nobody holds control');
});

test('an offered flight says accept first (H205; DES §5.4)', () => {
  const world = authorityWorld({ f1: { control: held('CD') }, requests: [request('r1', 'CD', 'GC')] });
  const o = opts(world, 'f1', 'GC');
  assert.equal(o.surface.writable, false);
  assert.equal(o.surface.reason, 'offered by CD: accept first');
  assert.equal(o.emergency.reason, 'offered by CD: accept first');
  assert.deepStrictEqual(o.requests, [{ requestId: 'r1', fact: 'control', kind: 'agree', from: 'CD', shape: 'none' }]);
});

test('the release request rides on AP, oldest first (DES §5.4, §5.7; 4-3-4)', () => {
  const rel = (id) => request(id, 'system', 'AP', { factName: 'clearance', kind: 'released' });
  const world = authorityWorld({ f1: { control: held('LC') },
    requests: [rel('r10'), rel('r2'), request('r3', 'system', 'PAR', { factName: 'clearance', kind: 'released' }),
      { ...rel('r1'), state: 'VOID' }, { ...rel('r4'), subjectId: 'f2' }] });
  const o = opts(world, 'f1', 'AP');
  assert.equal(o.requests[0].fact, 'clearance');
  assert.deepStrictEqual(o.requests.map(r => r.requestId), ['r2', 'r10']);
  assert.equal(o.requests[0].requestId, oldestFor(world, 'f1', 'AP').id);
  assert.deepStrictEqual(o.requests[0], { requestId: 'r2', fact: 'clearance', kind: 'released', from: 'system', shape: 'none' });
  assert.deepStrictEqual(opts(world, 'f1', 'LC').requests, []);
});

test('place facts on a runway end and a runway (questions.md Q9; DES §5.10; H202)', () => {
  const world = authorityWorld();
  const ap = opts(world, 'LTAG/05', 'AP');
  assert.deepStrictEqual(Object.keys(ap), ['releaseSwitch', 'runwayUse', 'requests']);
  assert.deepStrictEqual(ap.releaseSwitch, { fact: 'releaseSwitch', writable: true, shape: 'choice', choices: ['AUTO', 'REQUIRED'],
    tokens: tokensFor('releaseSwitch'), version: 0 });
  assert.ok(ap.releaseSwitch.tokens.length > 0);
  for (const hat of ['LC', 'GC', 'CD', 'PAR', 'OPS']) {
    const o = opts(world, 'LTAG/05', hat);
    assert.equal(o.releaseSwitch.writable, false, hat);
    assert.equal(o.releaseSwitch.reason, 'AP gives the release', hat);
  }
  const runway = opts(world, 'LTAG/05-23', 'LC');
  assert.equal(runway.runwayStatus.writable, true);
  assert.deepStrictEqual(runway.runwayStatus.choices, ['OPEN', 'CLOSED', 'SUSPENDED_WORKS', 'SUSPENDED_INSPECTION']);
  assert.equal(opts(world, 'LTAG/05-23', 'AP').runwayStatus.reason, 'LC owns the runway');
});

test('the runway in use: the runway owner types it on an end, with its words; nobody else (V26-PLAN-4A, 3-5-1)', () => {
  const world = authorityWorld();
  const lc = opts(world, 'LTAG/05', 'LC').runwayUse;
  assert.equal(lc.writable, true, JSON.stringify(lc));
  assert.equal(lc.shape, 'text');
  assert.deepStrictEqual(lc.tokens, tokensFor('runwayUse'));
  assert.equal(opts(world, 'LTAG/05', 'AP').runwayUse.reason, 'LC owns the runway');
});

test('an airborne arrival: the field-owner probe tries the hat\'s fields (questions.md Q29; 3-10-5)', () => {
  const world = authorityWorld({ f1: { control: held('AP'), surface: ['AIRBORNE'] } });
  const lc = opts(world, 'f1', 'LC');
  assert.equal(lc.surface.writable, true);
  assert.equal(lc.pattern.writable, true);
  assert.deepStrictEqual(lc.pattern.choices, ['IN_PATTERN', 'GO_AROUND', 'CLOSED_TRAFFIC']);
  const ap = opts(world, 'f1', 'AP');
  assert.equal(ap.surface.writable, false);
  assert.equal(ap.surface.reason, 'GC owns the movement area');            // taxi, the first kind, at AP's field LTAG
  assert.equal(ap.pattern.writable, true, 'the holder asks for a report (TBL 2-3-12)');
  // on the ground at a runway end: the flight's own end decides, first
  const ground = authorityWorld({ f1: { control: held('LC'), surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }] } });
  assert.equal(opts(ground, 'f1', 'LC').surface.writable, true);
  assert.equal(opts(ground, 'f1', 'AP').surface.reason, 'GC owns the movement area');
});

test('an approval the holder lifts itself stays writable, the reason says how (5-4-5 b; S9)', () => {
  const world = authorityWorld({ f1: { control: agreed('AP', { position: 'LC' }, AP_LC) } });
  const o = opts(world, 'f1', 'AP');
  assert.equal(o.vertical.writable, true);
  assert.equal(o.vertical.reason, 'needs LC\'s approval: CW LC');
  assert.equal(o.radarId.writable, true);
  assert.equal(Object.hasOwn(o.radarId, 'reason'), false);
});

test('a hat the session does not hold writes nothing; an ended flight neither (DES §5.6 step 1; §5.1 life)', () => {
  const world = authorityWorld({ f1: { control: held('AP') }, ended: ['f2'] });
  const notHeld = opts(world, 'f1', 'AP', ['LC']);
  assert.equal(notHeld.vertical.writable, false);
  assert.equal(notHeld.vertical.reason, 'AP is not a Position this session holds');
  const ended = opts(world, 'f2', 'OPS');
  assert.ok(Object.keys(FLIGHT_FACTS).every(f => ended[f].writable === false && ended[f].reason === 'the flight has ended'));
  assert.equal(optionsFor(deepFreeze(world), 'f9', 'AP', ['AP'], fixtureCtx({ world })), null);
});

test('every fact has a shape; choices are its states; deterministic (DES §5.7)', () => {
  for (const [name, mod] of [...Object.entries(FLIGHT_FACTS), ...Object.entries(PLACE_FACTS), ...Object.entries(SHIP_AIRCRAFT_FACTS)]) {
    assert.ok(Object.hasOwn(SHAPES, name), name);
    const s = SHAPES[name];
    if (s.shape === 'choice') assert.ok(s.choices.every(c => mod.states.includes(c)), name);
    if (s.shape !== 'none') assert.ok(tokensFor(name).length > 0, `${name}: a shape without tokens`);
  }
  const world = authorityWorld({ f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC')] });
  const a = opts(world, 'f1', 'LC');
  const b = opts(structuredClone(world), 'f1', 'LC');
  assert.deepStrictEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepStrictEqual(Object.keys(a), [...Object.keys(FLIGHT_FACTS), 'requests']);
});

test('a fact no typed word routes to is not writable, for any hat (R1 M3; DES §5.7: the client draws what it can type)', () => {
  const world = authorityWorld({ f1: { control: held('AP') } });
  for (const hat of ['OPS', 'CD', 'AP', 'LC']) {
    const o = opts(world, 'f1', hat);
    for (const [name, d] of Object.entries(o)) {
      if (name === 'requests' || d.tokens.length > 0) continue;
      assert.equal(d.writable, false, `${hat} ${name}`);
      assert.equal(d.shape, 'none', `${hat} ${name}`);
    }
    assert.deepStrictEqual({ writable: o.plan.writable, reason: o.plan.reason, tokens: o.plan.tokens },
      { writable: false, reason: 'no typed word writes it', tokens: [] }, hat);
  }
});

test('diff names only what changed (H197; DES §5.7)', () => {
  const w0 = authorityWorld({ f1: { control: held('AP') } });
  const w1 = typed(w0, 'AP', 'f1', '120');                                  // one entry apart: vertical maintain
  const prev = { f1: { AP: opts(w0, 'f1', 'AP'), LC: opts(w0, 'f1', 'LC') }, f2: { AP: opts(w0, 'f2', 'AP') } };
  const next = { f1: { AP: opts(w1, 'f1', 'AP') }, f2: { AP: opts(w1, 'f2', 'AP') } };
  const d = diffOptions(prev, next);
  assert.deepStrictEqual(d, { f1: { AP: { vertical: next.f1.AP.vertical }, LC: null } });
  assert.equal(d.f1.AP.vertical.version, 1);
  assert.deepStrictEqual(diffOptions(next, next), {});
  // a removed subject is null; a new one comes whole
  assert.deepStrictEqual(diffOptions(prev, { f1: prev.f1 }), { f2: null });
  assert.deepStrictEqual(diffOptions({}, { f2: prev.f2 }), { f2: { AP: prev.f2.AP } });
  // a request that opened rides as `requests`
  const w2 = { ...w1, requests: { r9: request('r9', 'system', 'AP', { factName: 'clearance', kind: 'released' }) } };
  const d2 = diffOptions(next, { ...next, f1: { AP: opts(w2, 'f1', 'AP') } });
  assert.deepStrictEqual(d2, { f1: { AP: { requests: [{ requestId: 'r9', fact: 'clearance', kind: 'released', from: 'system',
    shape: 'none' }] } } });
});

test('the names a strip takes alone: its hat\'s receivers are a token of the frequency (H285)', () => {
  const o = opts(authorityWorld({ f1: { control: held('LC') } }), 'f1', 'LC');
  assert.ok(o.frequency.tokens.some(t => new RegExp(t).test('AP')));
});
