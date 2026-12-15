// Routes and runway words as a controller types them (STATE-MODEL-PLAN-S3 Task 2; S3 handoff §7): the route words of a
// typed or filed route, the cleared route on the lateral fact (effect row 33, H195) so a DCT trims it, and the flight's
// own runway end behind a bare runway word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx, entry, step, undoStep } from './helpers/flight-engine-world.mjs';
import { fixtureCtx } from './helpers/flight-lookups.mjs';
import { withFlight } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const { routeWords } = require('../src/flight/grammar/route-words.js');
const { parseEntry } = require('../src/flight/grammar/index.js');

const ends = { departure: 'LTAG', destination: 'LCRA' };
const PLAN = { ...ends, route: 'DCT TARSU UL620 MANAZ DCT' };
const filed = (over = {}) => ({ filedPlan: (id) => (id === 'f1' ? { ...PLAN, ...over } : null) });
const R = ['TARSU', 'UL620', 'MANAZ'];

test('routeWords: DCT and the route\'s own airports are no route names; anything else stays for the transition', () => {
  assert.deepEqual(routeWords(['LTAG', 'DCT', 'TARSU', 'UL620', 'MANAZ', 'DCT', 'LCRA'], ends), R);
  assert.deepEqual(routeWords(['DCT', 'XXXXX'], ends), ['XXXXX']);
  assert.deepEqual(routeWords(['TARSU', 'LTAF'], ends), ['TARSU', 'LTAF'], 'an airport that is neither end');
  assert.deepEqual(routeWords(['TARSU', 'LTAG', 'MANAZ'], ends), ['TARSU', 'LTAG', 'MANAZ'], 'an end in the middle is a name');
  assert.deepEqual(routeWords(['LTAG', 'LTAG'], { departure: 'LTAG', destination: 'LTAG' }), []);
  assert.deepEqual(routeWords(['TARSU'], { departure: null, destination: null }), ['TARSU']);
  assert.deepEqual(routeWords(['DCT', 'LTAG', 'DCT', 'TARSU'], ends), ['TARSU']);
});

const parse = (text, world, hat, lookups) => parseEntry(text, { ...engineCtx(lookups), world, subjectId: 'f1', hat });

test('C VIA and VIA take the route as it is spoken or filed', () => {
  const w = engineWorld();
  assert.deepEqual(parse('C VIA LTAG DCT TARSU DCT MANAZ DCT LCRA REL', w, 'CD', filed()).args, { route: ['TARSU', 'MANAZ'], release: 'REL' });
  assert.deepEqual(parse('VIA DCT TARSU UL620 MANAZ LCRA', w, 'AP', filed()).args, { route: R });
  assert.deepEqual(parse('VIA SID TARSU1A LTAG TARSU DCT MANAZ', w, 'AP', filed()).args, { route: ['TARSU', 'MANAZ'], sid: 'TARSU1A' });
  for (const text of ['C VIA LTAG DCT', 'VIA DCT']) {
    const got = parse(text, w, 'AP', filed());
    assert.deepEqual([got.refusal, got.detail], ['BAD_ARGS', 'missing route'], text);
  }
  const cleared = engineWorld({ f1: { clearance: ['CLEARED', { destination: 'LTAC' }] } });
  assert.deepEqual(parse('C VIA TARSU LTAC', cleared, 'CD', filed()).args, { route: ['TARSU'] }, 'the amended destination (4-2-5)');
});

test('row 33: a clearance puts its route on the lateral fact, so DCT trims it (H195)', () => {
  const ctx = engineCtx(filed());
  const clear = (args, setup = {}, lookups = ctx) => {
    const w = engineWorld({ f1: { control: ['HELD', { holder: 'CD' }], ...setup } });
    return step(w, entry(w, 'CD', 'f1', 'clearance', 'clear', args), lookups);
  };
  const route = (world) => world.flights.f1.facts.lateral.values.route;

  const asFiled = clear({ asFiled: true });
  assert.deepEqual(route(asFiled.world), R, 'C: the filed route');
  const airborne = structuredClone(asFiled.world);
  airborne.flights.f1.facts.control = { state: 'HELD', values: { ...airborne.flights.f1.facts.control.values, holder: 'AP' }, version: 9 };
  const direct = step(airborne, entry(airborne, 'AP', 'f1', 'lateral', 'direct', { fix: 'MANAZ' }), ctx);
  assert.equal(direct.world.flights.f1.facts.lateral.state, 'ROUTE');
  assert.deepEqual(route(direct.world), ['MANAZ']);

  assert.deepEqual(route(clear({ route: ['KEMER', 'MANAZ'] }).world), ['KEMER', 'MANAZ'], 'C VIA: the typed route');
  assert.deepEqual(route(clear({ asFiled: true }, { lateral: ['DIRECT', { fix: 'KEMER' }] }).world), R);
  const vectored = clear({ asFiled: true }, { lateral: ['VECTORED', { heading: 90 }] });
  assert.equal(vectored.world.flights.f1.facts.lateral.state, 'VECTORED', 'a vector stands');

  const old = { lateral: ['ROUTE', { route: ['KEMER'] }] };
  assert.deepEqual(route(clear({ asFiled: true }, old, engineCtx(filed({ route: 'TARSU XXXXX' }))).world), ['KEMER'],
    'a fix the map does not know never refuses a clearance as filed');
  assert.deepEqual(route(clear({ asFiled: true }, old, engineCtx(filed({ route: null }))).world), ['KEMER']);
  assert.deepEqual(route(clear({ asFiled: true }, old, engineCtx()).world), ['KEMER'], 'no plan');

  const undone = undoStep(asFiled.world, asFiled.item, 'CD', ctx);
  assert.equal(undone.world.flights.f1.facts.clearance.state, 'NONE');
  assert.deepEqual(route(undone.world), []);
});

test('a bare runway word is the flight\'s own end: cleared for, else its approach, else the one it holds short of', () => {
  const at = (facts, text) => {
    const got = parseEntry(text, fixtureCtx({ hat: 'LC', ...withFlight(facts) }));
    return got.refusal ? `${got.refusal} ${got.detail}` : got.args;
  };
  const E05 = 'LTAG/05';
  const E23 = 'LTAG/23';
  const holding = { surface: { state: 'HOLDING_SHORT', values: { runwayEnd: E05 } } };
  assert.deepEqual(at(holding, 'TO'), { runwayEnd: E05 });
  assert.deepEqual(at(holding, 'W'), { runwayEnd: E05 });
  assert.deepEqual(at(holding, 'W @B'), { runwayEnd: E05, intersection: 'B' });
  assert.deepEqual(at(holding, 'TO 23'), { runwayEnd: E23 }, 'a typed runway wins');
  const inbound = { surface: { state: 'AIRBORNE', values: { runwayEnd: null } }, lateral: { state: 'APPROACH_CLEARED', values: { approach: { type: 'ILS', runwayEnd: E23 } } } };
  for (const [word, landingType] of [['LD', 'FULL_STOP'], ['TG', 'TOUCH_AND_GO'], ['SG', 'STOP_AND_GO'], ['LA', 'LOW_APPROACH'], ['OPT', 'OPTION']]) {
    assert.deepEqual(at(inbound, word), { runwayEnd: E23, landingType });
  }
  assert.deepEqual(at(inbound, 'LA RSTR'), { runwayEnd: E23, landingType: 'LOW_APPROACH', restrictedLowApproach: true });
  assert.deepEqual(at(inbound, 'CONT'), { runwayEnd: E23 });
  const taxiing = { surface: { state: 'TAXIING', values: { runwayEnd: null, holdShort: [E05] } } };
  assert.deepEqual(at(taxiing, 'HS'), { runwayEnd: E05 });
  assert.match(at({ surface: { state: 'TAXIING', values: { holdShort: [E05, E23] } } }, 'HS'), /^BAD_ARGS missing runway/, 'two: none is taken');
  for (const word of ['TO', 'W', 'CONT', 'LD', 'TG', 'SG', 'LA', 'OPT', 'HS', 'LA RSTR', 'W @B']) {
    assert.equal(at({ surface: { state: 'AIRBORNE', values: {} } }, word), 'BAD_ARGS missing runway', word);
  }
});

test('H290: a route ends at the first word that is no fix or airway, and never in a word that is a turn or a speed', () => {
  const w = engineWorld();
  const why = (text) => { const got = parse(text, w, 'AP', filed()); return got.refusal ? `${got.refusal} ${got.detail}` : got.args.route; };
  for (const verb of ['VIA', 'C VIA']) {
    assert.equal(why(`${verb} KEMER TARSU 240`), 'UNKNOWN_FIX 240', verb);
    assert.equal(why(`${verb} KEMER TARSU L090`), 'BAD_ARGS unexpected L090', verb);
    assert.equal(why(`${verb} KEMER TARSU S210`), 'BAD_ARGS unexpected S210', verb);
    assert.deepEqual(why(`${verb} KEMER L620 TARSU`), ['KEMER', 'L620', 'TARSU'], verb);
    assert.deepEqual(why(`${verb} TARSU UL620 MANAZ`), R, verb);
  }
});
