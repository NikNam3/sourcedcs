// The words that are valid now for a strip (STATE-MODEL-PLAN-S3 Task 3; docs/wip/STATE-MODEL-S3-HANDOFF.md §7;
// DES-STATE-MODEL §5.7, H197): suggestFor dry-runs each candidate through the grammar and the engine, so an offered word
// is one the server takes; what the engine takes but nobody would say to a flight on the ground is not offered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';
import { twoFieldLookups, fixtureCtx, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';
import { withRunwayEnds } from './helpers/flight-engine-world.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { suggestFor, dryRun } = require('../src/flight/suggest/index.js');
const { retype } = require('../src/flight/suggest/retype.js');
const { newPlace } = require('../src/flight/record.js');

const FILED = { filedPlan: (id) => (id === 'f1' ? { departure: 'LTAG', destination: 'LTAG', route: 'TARSU KEMER' } : null) };
const TRACKED = { track: () => ({ airborne: true, altFt: 5000, aglFt: 4800, turning: false, finalNm: () => null, fafNm: () => null }) };
const held = (holder) => ({ control: ['HELD', { holder }] });
const runway = (w, state = 'OPEN') => {
  w.places['LTAG/05-23'] = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['runwayStatus'] });
  w.places['LTAG/05-23'].facts.runwayStatus.state = state;
  return w;
};
const ask = (world, hat, { id = 'f1', hats = [hat], lookups = {} } = {}) =>
  suggestFor(deepFreeze(world), id, hat, hats, engineCtx({ ...FILED, ...lookups }));
const texts = (words) => words.map(w => w.text);

/** Every closed word, sent as it stands, is taken. */
function allTaken(world, hat, words, { id = 'f1', hats = [hat], lookups = {} } = {}) {
  for (const w of words.filter(x => !x.open)) {
    const got = dryRun(world, id, hat, hats, w.text, engineCtx({ ...FILED, ...lookups }));
    assert.ok(!got.refusal, `${w.text}: ${JSON.stringify(got)}`);
    assert.equal(got.fact, w.fact, w.text);
  }
}

test('a parked flight at clearance delivery: the clearance words, nothing a flight in the air needs', () => {
  const w = runway(engineWorld({ f1: held('CD') }));
  const words = ask(w, 'CD');
  const t = texts(words);
  for (const want of ['CAF', 'CLR ', 'FC GC', 'HO GC']) assert.ok(t.includes(want), `${want} in ${t.join(', ')}`);
  for (const no of ['ILS 05', 'GA', 'RC', 'RTE ', 'DCT TARSU', 'CXL', 'PAT ', 'S', 'CTO 05', 'FC AP', 'FC LC']) assert.ok(!t.includes(no), no);
  assert.deepEqual(words.find(x => x.text === 'CAF'), { text: 'CAF', open: false, fact: 'clearance' });
  assert.deepEqual(words.find(x => x.text === 'CLR '), { text: 'CLR ', open: true, fact: 'clearance' });
  assert.equal(new Set(t).size, t.length, 'each word once');
  allTaken(w, 'CD', words);
});

test('holding short: the flight\'s own runway, and nothing on a closed one or before the release', () => {
  const at = { ...held('LC'), surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['RELEASED', { asFiled: true, release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] };
  const t = texts(ask(runway(engineWorld({ f1: at })), 'LC'));
  assert.ok(t.includes('LUAW 05') && t.includes('CTO 05'), t.join(', '));
  assert.ok(!t.includes('CTO 23') && !t.includes('LUAW 23') && !t.includes('L 05'));
  const closed = texts(ask(runway(engineWorld({ f1: at }), 'CLOSED'), 'LC'));
  assert.ok(!closed.includes('LUAW 05') && !closed.includes('CTO 05'), closed.join(', '));
  const unreleased = texts(ask(runway(engineWorld({ f1: { ...at, clearance: ['HOLD_FOR_RELEASE', { asFiled: true, runwayEnd: 'LTAG/05' }] } })), 'LC'));
  assert.ok(unreleased.includes('LUAW 05') && !unreleased.includes('CTO 05'));
});

test('an inbound at approach: approaches to each end, DCT to each fix of its route, open headings', () => {
  const w = runway(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'], clearance: ['RELEASED', { asFiled: true, release: 'REL' }],
    lateral: ['ROUTE', { route: ['TARSU', 'UL620', 'KEMER'] }] } }));
  const words = ask(w, 'AP', { lookups: TRACKED });
  const t = texts(words);
  for (const want of ['ILS 05', 'ILS 23', 'VA 05', 'DCT TARSU', 'DCT KEMER', 'DCT ', 'FH', 'TL', 'RTE ', 'S', 'FC LC', 'FC PAR', 'MAYDAY']) {
    assert.ok(t.includes(want), `${want} in ${t.join(', ')}`);
  }
  for (const no of ['DCT UL620', 'CLR ', 'CAF', 'TX ', 'PRK', 'LND', 'FC CD']) assert.ok(!t.includes(no), no);
  assert.equal(words.find(x => x.text === 'FH').open, true);
  allTaken(w, 'AP', words, { lookups: TRACKED });
  const noTrack = runway(engineWorld({ f1: { ...held('LC'), surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } }));
  assert.ok(texts(ask(noTrack, 'LC')).includes('LND'), 'nobody sees it land: the controller says so');
});

test('a Position that may not write is offered nothing but what it may', () => {
  const t = texts(ask(runway(engineWorld({ f1: held('CD') })), 'PAR'));
  for (const no of ['CAF', 'FC GC', 'FH', 'CLR ', 'TX ']) assert.ok(!t.includes(no), no);
});

test('a place: the switch the other way, every other runway status', () => {
  const w = runway(engineWorld());
  assert.deepEqual(ask(w, 'AP', { id: 'LTAG/05' }), [{ text: 'RQD', open: false, fact: 'releaseSwitch' }]);
  assert.deepEqual(texts(ask(engineWorld({ switches: { 'LTAG/05': 'REQUIRED' } }), 'AP', { id: 'LTAG/05' })), ['AUTO']);
  assert.deepEqual(texts(ask(w, 'LC', { id: 'LTAG/05-23' })), ['CLSD', 'WORKS', 'INSP']);
  assert.deepEqual(ask(w, 'GC', { id: 'LTAG/05-23' }), []);
  assert.deepEqual(ask(w, 'LC', { id: 'nobody' }), []);
});

const bothFields = { fieldsOf: (p) => (p === 'AP' ? ['LTAG', 'LTAN'] : ['LTAG']), routes: (from) => INCIRLIK_ROUTES.filter(r => r.from === from) };
const inbound = () => withRunwayEnds(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'] } }), {}, ['LTAN/05', 'LTAN/23']);

test('two fields: each runway is offered whole, and a CHOOSE comes back as whole entries (Review Focus 4)', () => {
  const ctx = (over = {}) => fixtureCtx({ now: 1000, lookups: twoFieldLookups({ ...FILED, ...bothFields, ...over }) });
  const t = texts(suggestFor(inbound(), 'f1', 'AP', ['AP'], ctx()));
  for (const want of ['ILS LTAG/05', 'ILS LTAN/05']) assert.ok(t.includes(want), t.join(', '));
  assert.ok(!t.includes('ILS 05'));
  const tries = (c) => (text) => dryRun(inbound(), 'f1', 'AP', ['AP'], text, c);
  const got = tries(ctx())('ILS 05');
  assert.equal(got.refusal, 'CHOOSE');
  assert.deepEqual(retype('ILS 05', got.candidates, tries(ctx())), ['ILS LTAG/05', 'ILS LTAN/05']);
  const one = ctx({ fieldOf: (e) => ({ 'LTAG/05': 'LTAG', 'LTAG/23': 'LTAG', 'LTAN/23': 'LTAN' }[e] ?? null) });
  assert.deepEqual(retype('ILS 05', ['LTAG/05', 'LTAN/05'], tries(one)), ['ILS LTAG/05'], 'only the end that exists');
  assert.deepEqual(retype('PAT DOWNWIND', ['@LTAG', '@LTAN'], (x) => (/^PAT @LTA[GN] DOWNWIND$/.test(x) ? { fact: 'pattern' } : { refusal: 'BAD_ARGS' })),
    ['PAT @LTAG DOWNWIND', 'PAT @LTAN DOWNWIND']);
  assert.deepEqual(retype('FC LC', ['SFA'], (x) => (x === 'FC LC SFA' ? { fact: 'frequency' } : { refusal: 'BAD_ARGS' })), ['FC LC SFA']);
});

test('asking changes nothing and is quick with 60 flights', () => {
  const w = runway(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'] } }));
  for (let i = 10; i < 70; i++) w.flights[`f${i}`] = { ...structuredClone(w.flights.f2), id: `f${i}`, callsign: `X${i}`, beacon: null };
  const before = structuredClone(w);
  ask(w, 'AP', { lookups: TRACKED });
  const t0 = performance.now();
  ask(w, 'AP', { lookups: TRACKED });
  const ms = performance.now() - t0;
  assert.deepStrictEqual(w, before);
  assert.ok(ms < 50, `${ms} ms`);
});
