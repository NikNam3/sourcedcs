// The words that are valid now for a strip (STATE-MODEL-PLAN-S3 Task 3; docs/wip/STATE-MODEL-S3-HANDOFF.md §7;
// DES-STATE-MODEL §5.7, H197): suggestFor dry-runs each candidate through the grammar and the engine, so an offered word
// is one the server takes; what the engine takes but nobody would say to a flight on the ground is not offered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';
import { twoFieldLookups, fixtureCtx, INCIRLIK_ROUTES, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';
import { withRunwayEnds } from './helpers/flight-engine-world.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { suggestFor, suggestLine, dryRun } = require('../src/flight/suggest/index.js');
const { retype } = require('../src/flight/suggest/retype.js');
const { newPlace } = require('../src/flight/record.js');
const { foldLine } = require('../src/flight/line/fold.js');
const { ROLES } = require('../src/facility/roles.js');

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
  for (const want of ['C', 'C VIA ', 'GC', 'MON GC']) assert.ok(t.includes(want), `${want} in ${t.join(', ')}`);
  for (const no of ['ILS 05', 'GA', 'RC', 'VIA ', 'TARSU', 'X IFR', 'DOWNWIND', 'S', 'TO 05', 'AP', 'LC', 'HO GC', 'X E']) assert.ok(!t.includes(no), no); // HO is for radar
  assert.deepEqual(words.find(x => x.text === 'C'), { text: 'C', open: false, fact: 'clearance' });
  assert.deepEqual(words.find(x => x.text === 'C VIA '), { text: 'C VIA ', open: true, fact: 'clearance' });
  assert.equal(new Set(t).size, t.length, 'each word once');
  allTaken(w, 'CD', words);
});

test('holding short: the flight\'s own runway, and nothing on a closed one or before the release', () => {
  const at = { ...held('LC'), surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['RELEASED', { asFiled: true, release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] };
  const t = texts(ask(runway(engineWorld({ f1: at })), 'LC'));
  assert.ok(t.includes('W 05') && t.includes('TO 05'), t.join(', '));
  assert.ok(!t.includes('TO 23') && !t.includes('W 23') && !t.includes('LD 05'));
  const closed = texts(ask(runway(engineWorld({ f1: at }), 'CLOSED'), 'LC'));
  assert.ok(!closed.includes('W 05') && !closed.includes('TO 05'), closed.join(', '));
  const unreleased = texts(ask(runway(engineWorld({ f1: { ...at, clearance: ['HOLD_FOR_RELEASE', { asFiled: true, runwayEnd: 'LTAG/05' }] } })), 'LC'));
  assert.ok(unreleased.includes('W 05') && !unreleased.includes('TO 05'));
});

test('an inbound at approach: approaches to each end, each fix of its route, open headings', () => {
  const w = runway(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'], clearance: ['RELEASED', { asFiled: true, release: 'REL' }],
    lateral: ['ROUTE', { route: ['TARSU', 'UL620', 'KEMER'] }] } }));
  const words = ask(w, 'AP', { lookups: TRACKED });
  const t = texts(words);
  for (const want of ['ILS 05', 'ILS 23', 'VA 05', 'TARSU', 'KEMER', 'H', 'L', 'R', 'VIA ', 'S', 'LC', 'HO LC', 'PAR', 'MAYDAY']) {
    assert.ok(t.includes(want), `${want} in ${t.join(', ')}`);
  }
  for (const no of ['UL620', 'C VIA ', 'C', 'T ', 'PRK', 'LND', 'CD']) assert.ok(!t.includes(no), no);
  assert.equal(words.find(x => x.text === 'H').open, true);
  allTaken(w, 'AP', words, { lookups: TRACKED });
  const noTrack = runway(engineWorld({ f1: { ...held('LC'), surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } }));
  assert.ok(texts(ask(noTrack, 'LC')).includes('LND'), 'nobody sees it land: the controller says so');
});

test('a Position that may not write is offered nothing but what it may', () => {
  const t = texts(ask(runway(engineWorld({ f1: held('CD') })), 'PAR'));
  for (const no of ['C', 'GC', 'H', 'C VIA ', 'T ']) assert.ok(!t.includes(no), no);
});

test('what is offered is what is typed: the approach it is cleared for behind X, a fix named like a verb behind DCT', () => {
  const approach = { type: 'VA', start: null, joins: null, runwayEnd: 'LTAG/05', straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null };
  const w = runway(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'], lateral: ['APPROACH_CLEARED', { approach, route: ['MARSA'] }] } }));
  const lookups = { ...TRACKED, isFix: (n) => n === 'MARSA' };
  const t = texts(ask(w, 'AP', { lookups }));
  assert.ok(t.includes('X VA') && !t.includes('X ILS'), t.join(', '));
  assert.ok(t.includes('DCT MARSA') && !t.includes('MARSA'));
});

test('the runway it has stands beside the other one: a bare ILS or LD never is the opposite end', () => {
  const approach = { type: 'ILS', start: null, joins: null, runwayEnd: 'LTAG/05', straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null };
  const inbound = texts(ask(runway(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'], lateral: ['APPROACH_CLEARED', { approach, route: [] }] } })), 'AP', { lookups: TRACKED }));
  assert.deepEqual(inbound.filter(x => x.startsWith('ILS ')), ['ILS 05', 'ILS 23']);
  const landing = texts(ask(runway(engineWorld({ f1: { ...held('LC'), surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } })), 'LC', { lookups: TRACKED }));
  assert.notDeepEqual(landing.filter(x => x.startsWith('LD ')), ['LD 23']);
});

test('X ALT for a VFR flight that has an altitude', () => {
  const at = (rules, alt) => texts(ask(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'], rules: [rules], vertical: ['ASSIGNED', { alt }] } }), 'AP'));
  assert.deepEqual([['VFR', 70], ['VFR', null], ['IFR', 70]].map(a => at(...a).includes('X ALT')), [true, false, false]);
});

test('X E while an altitude is expected', () => {
  const at = (over) => texts(ask(engineWorld({ f1: { ...held('CD'), vertical: ['ASSIGNED', { alt: 220, ...over }] } }), 'CD'));
  assert.ok(at({ expectAlt: 230 }).includes('X E'));
  assert.ok(!at({}).includes('X E'));
});

test('a place: the switch the other way, every other runway status', () => {
  const w = runway(engineWorld());
  assert.deepEqual(ask(w, 'AP', { id: 'LTAG/05' }), [{ text: 'HFR', open: false, fact: 'releaseSwitch' }]);
  assert.deepEqual(texts(ask(engineWorld({ switches: { 'LTAG/05': 'REQUIRED' } }), 'AP', { id: 'LTAG/05' })), ['X HFR']);
  assert.deepEqual(texts(ask(w, 'LC', { id: 'LTAG/05-23' })), ['CLSD', 'WORKS', 'INSP']);
  assert.deepEqual(ask(w, 'GC', { id: 'LTAG/05-23' }), []);
  assert.deepEqual(ask(w, 'LC', { id: 'nobody' }), []);
});

// The runway in use (V26-PLAN-4A; 3-5-1): the runway owner is offered it on an end by click (the strips header, the
// airport panel), with the common approaches; out of use only where it is in use; never on the end opposite one in use.
const USE_WORDS = ['USE', ...['ILS', 'TAC', 'VA', 'PA', 'SA', 'CT'].flatMap(a => [`USE ${a}`]), 'ARR',
  ...['ILS', 'TAC', 'VA', 'PA', 'SA', 'CT'].map(a => `ARR ${a}`), 'DEP'];
test('a runway end: the runway owner is offered the runway in use, and out of use where it is in', () => {
  assert.deepEqual(texts(ask(runway(engineWorld()), 'LC', { id: 'LTAG/05' })), USE_WORDS);
  const w = runway(engineWorld());
  w.places['LTAG/05'] = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch', 'runwayUse'] });
  w.places['LTAG/05'].facts.runwayUse.state = 'BOTH';
  assert.deepEqual(texts(ask(w, 'LC', { id: 'LTAG/05' })).filter(t => !t.startsWith('USE') && !t.startsWith('ARR')), ['DEP', 'X USE']);
  assert.deepEqual(texts(ask(w, 'LC', { id: 'LTAG/23' })), [], 'the opposite end of the pavement in use');
  assert.ok(!texts(ask(w, 'AP', { id: 'LTAG/05' })).some(t => USE_WORDS.includes(t) || t === 'X USE'), 'only the runway owner');
});

test('an end with a PAR: the PAR gets the approach value words, open for the number, and X for a set one (ADR 0190)', () => {
  const w = runway(engineWorld());
  w.places['LTAG/05'] = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch', 'parApproach'] });
  w.places['LTAG/05'].facts.parApproach = { state: 'SET', values: { tdzeFt: null, tchFt: null, dhFt: null, gpaDeg: 3.06 }, version: 1 };
  const words = ask(w, 'PAR', { id: 'LTAG/05' });
  assert.deepEqual(words.filter(x => x.open).map(x => x.text), ['TDZE ', 'TCH ', 'DH ', 'GPA ']);
  assert.deepEqual(texts(words.filter(x => !x.open)), ['X GPA']);
  assert.ok(!texts(ask(w, 'LC', { id: 'LTAG/05' })).some(t => /GPA|TDZE/.test(t)), 'not the tower\'s');
});

test('BD is offered on a PAR approach only (5-12-3)', () => {
  const on = (type) => texts(ask(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'], lateral: ['APPROACH_CLEARED', { approach: { type, start: null, joins: null, runwayEnd: 'LTAG/05', straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null } }] } }), 'AP', { lookups: TRACKED }));
  assert.ok(on('PA').includes('BD'));
  assert.ok(!on('ILS').includes('BD'));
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
  assert.deepEqual(retype('DOWNWIND', ['@LTAG', '@LTAN'], (x) => (/^DOWNWIND @LTA[GN]$/.test(x) ? { fact: 'pattern' } : { refusal: 'BAD_ARGS' })),
    ['DOWNWIND @LTAG', 'DOWNWIND @LTAN']);
  assert.deepEqual(retype('LC', ['SFA'], (x) => (x === 'LC SFA' ? { fact: 'frequency' } : { refusal: 'BAD_ARGS' })), ['LC SFA']);
  assert.deepEqual(retype('MARSA', ['FC MARSA', 'DCT MARSA'], (x) => (/^(FC|DCT) MARSA$/.test(x) ? {} : { refusal: 'BAD_ARGS' })), ['FC MARSA', 'DCT MARSA']);
  assert.deepEqual(retype('X VS', ['COLT21'], (x) => (x === 'X VS COLT21' ? {} : { refusal: 'BAD_ARGS' })), ['X VS COLT21']);
});

test('behind finished words: how the last action goes on, and what may come next (H290)', () => {
  const w = engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'] } });
  const parts = (text, hat = 'AP') => Object.fromEntries(suggestLine(deepFreeze(w), 'f1', hat, [hat], engineCtx({ ...FILED, ...TRACKED }), text)
    .map(p => [p.before, texts(p.words)]));
  const all = parts('l090  060 ');
  assert.deepEqual(Object.keys(all), ['', 'L090 060 ']);
  for (const want of ['S', 'ILS 05', 'LC', 'E ']) assert.ok(all['L090 060 '].includes(want), `${want} in ${all['L090 060 '].join(', ')}`);
  for (const no of ['L', 'H', 'RH', 'KEMER', 'C', 'PD ']) assert.ok(!all['L090 060 '].includes(no), `${no}: it would replace what is typed`);
  const two = parts('L090 ILS');
  assert.deepEqual(Object.keys(two), ['L090 '], 'ILS is no action yet');
  assert.ok(two['L090 '].includes('ILS 05'));
  assert.deepEqual(Object.keys(parts('S210 KEMER')), ['S210 ', 'S210 KEMER ']);
  const tower = engineWorld({ f1: { ...held('LC'), surface: ['AIRBORNE'] } });
  assert.deepEqual(suggestLine(deepFreeze(tower), 'f1', 'LC', ['LC'], engineCtx({ ...FILED, ...TRACKED }), 'DOWNWIND R KEMER').at(-1),
    { before: 'DOWNWIND R KEMER ', words: [] }, 'free text takes everything');
  const cd = engineWorld({ f1: held('CD') });
  const first = suggestLine(deepFreeze(cd), 'f1', 'CD', ['CD'], engineCtx(FILED), 'C');
  assert.deepEqual(first.map(p => p.before), ['', 'C ']);
  assert.ok(texts(first[0].words).includes('C VIA '), 'the first action goes on too');
  assert.deepEqual(suggestLine(deepFreeze(cd), 'f1', 'CD', ['CD'], engineCtx(FILED), 'MON').map(p => [p.before, texts(p.words).includes('MON GC')]), [['', true]]);
  assert.deepEqual(parts('060 CW LC'), {}, 'nothing comes behind CW');
  assert.deepEqual(Object.keys(parts('')), ['']);
});

test('asking changes nothing and is quick with 60 flights', () => {
  const w = runway(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'] } }));
  for (let i = 10; i < 70; i++) w.flights[`f${i}`] = { ...structuredClone(w.flights.f2), id: `f${i}`, callsign: `X${i}`, beacon: null };
  const before = structuredClone(w);
  ask(w, 'AP', { lookups: TRACKED });
  // The best of three: what it costs, not what else the machine was doing.
  const best = (fn) => Math.min(...[1, 2, 3].map(() => { const t = performance.now(); fn(); return performance.now() - t; }));
  const ms = best(() => ask(w, 'AP', { lookups: TRACKED }));
  assert.deepStrictEqual(w, before);
  assert.ok(ms < 50, `${ms} ms`);
  deepFreeze(w);
  const line = best(() => suggestLine(w, 'f1', 'AP', ['AP'], engineCtx({ ...FILED, ...TRACKED }), 'L090 060 S210 ILS 05'));
  // Against one word asked in the same moment, so a busy machine slows both: five actions, two lists of words: 6 to 28 times, measured.
  assert.ok(line < 60 * ms, `${line} ms for a line, ${ms} ms for a word`);
});

const AREAS_OF = { 'W-12': { rule: 'BLOCK', hot: [['w', 1, 200]] }, 'LTAN-B': { rule: 'CLASS_B', hot: [] } };
/** Airspaces as the flight machines ask for them, each used by OPS and controlled by CTR; `moae` the hot blocks of MOAE. */
function airspaces(moae, over = {}) {
  const all = Object.fromEntries(Object.entries({ MOAE: { rule: 'BLOCK', hot: moae }, ...AREAS_OF, ...over }).map(([id, { rule, hot = [] }]) =>
    [id, { id, rule, usingPositionId: 'OPS', controllingPositionId: 'CTR', hot: hot.map(([bookingId, lo, hi]) => ({ bookingId, lo, hi, text: `${lo}-${hi}` })) }]));
  const of = (rule) => Object.keys(all).filter(id => all[id].rule === rule);
  return { roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR }, airspace: (id) => all[id] ?? null, classB: () => of('CLASS_B'), irRoutes: () => of('IR'), hotAirspaces: () => Object.keys(all).filter(id => all[id].hot.length > 0) };
}
const LOW = ['b1', 50, 150];
const HIGH = ['b2', 160, 250];
const entryWords = (words) => texts(words.filter(w => w.fact === 'airspaceEntry'));

test('ENT: a hot block for its own Positions, Class B for a VFR flight\'s controller, an IR route where there are any (H302)', () => {
  const world = (holder, rules) => engineWorld({ f1: { ...held(holder), surface: ['AIRBORNE'], rules: [rules] } });
  const offered = (hat, moae, rules = 'IFR', over = {}) => entryWords(ask(world(hat, rules), hat, { lookups: airspaces(moae, over) }));
  assert.deepEqual(offered('CTR', []), ['ENT W-12'], 'a cold one is not offered');
  assert.deepEqual(offered('CTR', [LOW]), ['ENT MOAE', 'ENT W-12']);
  assert.deepEqual(offered('CTR', [LOW, HIGH]), ['ENT MOAE 050B150', 'ENT MOAE 160B250', 'ENT W-12'], 'of two blocks each by its own');
  for (const hat of ['CD', 'GC', 'LC', 'AP']) assert.deepEqual(offered(hat, [LOW]), [], `${hat} has no area`);
  assert.deepEqual(offered('AP', [LOW], 'VFR'), ['ENT LTAN-B']);
  assert.deepEqual(offered('AP', [LOW], 'IFR', { 'IR-107': { rule: 'IR' } }), ['ENT '], 'typed on: a map may have many');

  const lookups = { ...FILED, ...airspaces([LOW]) };
  const { world: after } = foldLine(world('CTR', 'IFR'), { hat: 'CTR', sessionHats: ['CTR'], subjectId: 'f1', text: 'ENT MOAE', basedOn: null, anyHat: false }, engineCtx(lookups)).steps.at(-1);
  assert.deepEqual(entryWords(ask(after, 'CTR', { lookups: airspaces([LOW]) })), ['ENT W-12', 'X ENT MOAE']);
});

test('the words that name another flight are offered with the nearest callsigns too, nearest first', () => {
  const w = engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'] }, f2: { ...held('AP'), surface: ['AIRBORNE'] },
    f3: { ...held('AP'), surface: ['AIRBORNE'] } });
  const at = { f1: { lat: 37, lon: 35.4 }, f2: { lat: 37.5, lon: 35.4 }, f3: { lat: 37.1, lon: 35.4 } };
  const track = (id) => (at[id] ? { ...TRACKED.track(), ...at[id] } : null);
  const words = ask(w, 'AP', { lookups: { track } });
  const t = texts(words);
  const [near, far] = [w.flights.f3.callsign, w.flights.f2.callsign];
  for (const verb of ['MARSA', 'FLW', 'FORM']) { // VS here: the dry run refuses it (no visual conditions known), whole or open
    assert.ok(t.includes(`${verb} ${near}`) && t.includes(`${verb} ${far}`), `${verb} in ${t.join(', ')}`);
    assert.ok(t.indexOf(`${verb} ${near}`) < t.indexOf(`${verb} ${far}`), 'nearest first');
    assert.ok(t.includes(`${verb} `), 'the open word stays, for any other callsign');
  }
  assert.ok(!t.some(x => x.endsWith(` ${w.flights.f1.callsign}`)), 'never itself');
  allTaken(w, 'AP', words, { lookups: { track } });
  // no track of its own: nothing near
  assert.ok(!texts(ask(w, 'AP')).includes(`MARSA ${near}`));
});

test('a pickup at a field without a tower: the clearance with its release in one entry, never at a towered field (ADR 0191 §4)', () => {
  const center = { roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR }, fieldsOf: (id) => (id === 'CTR' ? [] : ['LTAG']),
    filedPlan: () => ({ departure: 'LTXS', destination: 'LTAG', route: 'TARSU KEMER' }) };
  const w = engineWorld({ f1: held('CTR') });
  const words = ask(w, 'CTR', { lookups: center });
  const t = texts(words);
  for (const want of ['C REL', 'C REL VOID ', 'C HFR ']) assert.ok(t.includes(want), `${want} in ${t.join(', ')}`);
  assert.ok(!t.includes('C'), 'C alone is refused there (RELEASE_NOT_STATED)');
  assert.deepEqual(words.find(x => x.text === 'C HFR '), { text: 'C HFR ', open: true, fact: 'clearance' });
  allTaken(w, 'CTR', words, { lookups: center });
  const tower = texts(ask(runway(engineWorld({ f1: held('CD') })), 'CD'));
  for (const no of ['C REL', 'C REL VOID ', 'C HFR ']) assert.ok(!tower.includes(no), no);
});

test('AB for a pickup the radar did not see: offered to its issuer untracked, never tracked, never at LTAG before takeoff (ADR 0191 §6)', () => {
  const center = { roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR }, fieldsOf: (id) => (id === 'CTR' ? [] : ['LTAG']),
    filedPlan: () => ({ departure: 'LTXS', destination: 'LTAG', route: 'TARSU KEMER' }) };
  const w = engineWorld({ f1: { ...held('CTR'), clearance: ['RELEASED', { asFiled: true, release: 'REL' }] } });
  assert.ok(texts(ask(w, 'CTR', { lookups: center })).includes('AB'));
  assert.ok(!texts(ask(w, 'CTR', { lookups: { ...center, ...TRACKED } })).includes('AB'), 'the track binds it');
  assert.ok(!texts(ask(runway(engineWorld({ f1: held('LC') })), 'LC')).includes('AB'), 'a towered field: the takeoff clearance first');
});

test('a handoff word says what it does now: with a route the handoff, without one the pilot alone (H212)', () => {
  const noteOf = (lookups = {}) => Object.fromEntries(ask(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'] } }), 'AP', { lookups: { ...TRACKED, ...lookups } }).map(w => [w.text, w.note]));
  const n = noteOf();
  assert.deepEqual([n.LC, n['MON LC'], n['HO LC'], n.RC], ['handoff, then contact', 'handoff, then monitor', 'handoff, no frequency change', undefined]);
  const run = dryRun(deepFreeze(engineWorld({ f1: { ...held('AP'), surface: ['AIRBORNE'] } })), 'f1', 'AP', ['AP'], 'LC', engineCtx({ ...FILED, ...TRACKED, routes: () => [] }));
  assert.equal(run.note, 'contact only, no handoff');
});
