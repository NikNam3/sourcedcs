// The flight kit (STATE-MODEL-PLAN-S1 Task 1; docs/wip/DES-STATE-MODEL.md §5.1, §5.9): refusals, defineFact, the
// flight and place records, their persistence, the fact registries and the test helpers every later task uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable, deepFreeze } from './helpers/flight-kit.mjs';
import { fixtureLookups, fixtureCtx, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { refuse, isRefusal, REFUSALS } = require('../src/flight/refusal.js');
const { defineFact, registry, checkArgs } = require('../src/flight/fact-kit.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { newFlight, newPlace, writeRecord, readRecord } = require('../src/flight/record.js');
const { FLIGHT_FACTS, PLACE_FACTS } = require('../src/flight/facts/index.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

// The codes of the plan's Task 1, verbatim: a code is added here and in refusal.js together, nowhere else.
const CODES = `STALE_FACT UNKNOWN_SUBJECT SUBJECT_ENDED UNKNOWN_FACT UNKNOWN_KIND BAD_TRANSITION BAD_ARGS NOT_WRITER
NOBODY_HOLDS_CONTROL OFFERED_ACCEPT_FIRST RECEIVER_APPROVAL_NEEDED UNKNOWN_TOKEN AMBIGUOUS_TOKEN UNKNOWN_POSITION
UNKNOWN_FIX CHOOSE NO_ROUTE REQUEST_CLOSED NOT_ADDRESSEE NOT_PROPOSER LUAW_CONFLICT LANDING_CONFLICT
LOW_APPROACH_OVER_LUAW SECOND_LUAW LUAW_NIGHT_INTERSECTION LUAW_NOT_VISIBLE SPEED_INSIDE_5NM FREQ_CHANGE_RESTRICTED
OTP_NOT_IFR OTP_CLASS_A SVFR_OUTSIDE_SURFACE_AREA HOLD_NEEDS_EFC RELEASE_NOT_STATED NOT_UNDOABLE UNDO_SUPERSEDED
EFFECT_LOOP`.split(/\s+/);

const base = () => ({
  name: 'x', states: ['A'], initial: () => ({ state: 'A', values: {} }),
  transitions: { go: () => ({ state: 'A', values: {} }) }, writers: { go: { by: 'world' } }, cites: { go: '2-1-1' },
  persist: { version: 1, check: () => null },
});

// A throwaway fact for the record tests: version 2, whose step from 1 renames values.a to values.b.
const demo = defineFact({
  name: 'demo', states: ['IDLE', 'BUSY'], initial: () => ({ state: 'IDLE', values: { b: null } }),
  transitions: {
    start: (fact, args) => (typeof args.b === 'number' ? { state: 'BUSY', values: { ...fact.values, b: args.b } } : refuse('BAD_ARGS')),
    stop: (fact) => (fact.state === 'BUSY' ? { state: 'IDLE', values: fact.values } : refuse('BAD_TRANSITION')),
    poke: (fact) => { fact.values.b = 1; return { state: fact.state, values: fact.values }; },
  },
  writers: { start: { by: 'controlHolder' }, stop: [{ by: 'controlHolder' }, { by: 'world' }], poke: { by: 'world' } },
  cites: { start: 'local', stop: 'local', poke: 'local' },
  persist: {
    version: 2,
    check: (next) => (next.values.b === null || typeof next.values.b === 'number' ? null : 'b is not a number'),
    migrate: { 1: (stored) => ({ state: stored.state, values: { b: stored.values.a } }) },
  },
});
const rulesFake = defineFact({
  name: 'rules', states: ['VFR', 'IFR'], initial: ({ rules }) => ({ state: rules, values: {} }), initialNeeds: ['rules'],
  transitions: { ifr: () => ({ state: 'IFR', values: {} }) }, writers: { ifr: { by: 'world' } }, cites: { ifr: '4-2-8' },
  persist: { version: 1, check: () => null },
});
const lamp = defineFact({
  name: 'lamp', states: ['OFF', 'ON'], initial: () => ({ state: 'OFF', values: {} }),
  transitions: { on: () => ({ state: 'ON', values: {} }) }, writers: { on: { by: 'runwayOwner' } }, cites: { on: 'local' },
  persist: { version: 1, check: () => null },
});
// like surface: its initial needs `airborne`
const wheels = defineFact({
  name: 'wheels', states: ['DOWN', 'UP'], initialNeeds: ['airborne'],
  initial: ({ airborne }) => ({ state: airborne ? 'UP' : 'DOWN', values: {} }),
  transitions: { up: () => ({ state: 'UP', values: {} }) }, writers: { up: { by: 'world' } }, cites: { up: 'local' },
  persist: { version: 1, check: () => null },
});
// like control: no holder means NONE, so its initial needs nothing
const holder = defineFact({
  name: 'holder', states: ['NONE', 'HELD'],
  initial: ({ holder: h } = {}) => (h ? { state: 'HELD', values: { holder: h } } : { state: 'NONE', values: { holder: null } }),
  transitions: { take: () => ({ state: 'HELD', values: {} }) }, writers: { take: { by: 'anyPosition' } }, cites: { take: 'H213' },
  persist: { version: 1, check: () => null },
});
const REG = { flight: { demo, rules: rulesFake }, place: { lamp } };
const REG2 = { flight: { demo, rules: rulesFake, wheels, holder }, place: { lamp } };
const viper = (over = {}) => newFlight({ id: 'F1', callsign: 'VIPER11', aircraft: { type: 'F16', wake: 'L', military: true },
  beacon: null, rules: 'IFR', planRef: null, ...over }, REG);

test('refuse knows its codes', () => {
  assert.deepEqual(refuse('STALE_FACT', { by: 'AP' }), { refusal: 'STALE_FACT', by: 'AP' });
  assert.deepEqual(refuse('CHOOSE', { candidates: ['GC', 'LC'] }), { refusal: 'CHOOSE', candidates: ['GC', 'LC'] });
  assert.throws(() => refuse('NOPE'), /NOPE/);
  assert.throws(() => refuse('STALE_FACT', { refusal: 'BAD_ARGS' }), /refusal/);
});

test('REFUSALS is exactly the plan\'s list, frozen, code -> code', () => {
  assert.deepEqual(Object.keys(REFUSALS).sort(), [...CODES].sort());
  for (const c of CODES) assert.equal(REFUSALS[c], c);
  assert.ok(Object.isFrozen(REFUSALS));
});

test('isRefusal', () => {
  assert.equal(isRefusal(refuse('BAD_ARGS')), true);
  assert.equal(isRefusal({ state: 'A', values: {} }), false);
  assert.equal(isRefusal(null), false);
  assert.equal(isRefusal({ refusal: 'NOT_A_CODE' }), false);
});

test('defineFact refuses a kind without writer or cite', () => {
  assert.doesNotThrow(() => defineFact(base()));
  assert.throws(() => defineFact({ ...base(), cites: {} }), /x.*go/);
  assert.throws(() => defineFact({ ...base(), cites: { go: '  ' } }), /x.*go/);
  assert.throws(() => defineFact({ ...base(), writers: {} }), /x.*go/);
  assert.throws(() => defineFact({ ...base(), writers: { go: [] } }), /x.*go/);
  assert.throws(() => defineFact({ ...base(), writers: { go: { by: 'whoever' } } }), /x.*go.*whoever/);
  assert.throws(() => defineFact({ ...base(), writers: { go: { by: 'role' } } }), /x.*go.*role/);
  assert.doesNotThrow(() => defineFact({ ...base(), writers: { go: [{ by: 'role', role: 'LC' }, { by: 'world' }] } }));
  assert.throws(() => defineFact({ ...base(), writers: { go: { by: 'world' }, gone: { by: 'world' } } }), /x.*gone/);
  assert.throws(() => defineFact({ ...base(), cites: { go: 'local', gone: 'local' } }), /x.*gone/);
});

test('defineFact checks names, initial and persist', () => {
  assert.throws(() => defineFact({ ...base(), initial: () => ({ state: 'B', values: {} }) }), /x.*initial.*B/);
  assert.throws(() => defineFact({ ...base(), persist: { version: 0, check: () => null } }), /x.*persist\.version/);
  assert.throws(() => defineFact({ ...base(), persist: { version: 1 } }), /x.*persist\.check/);
  assert.throws(() => defineFact({ ...base(), persist: { version: 2, check: () => null, migrate: { 2: (s) => s } } }), /x.*migrate.*2/);
  assert.throws(() => defineFact({ ...base(), states: ['Lower'] }), /x.*Lower/);
  assert.throws(() => defineFact({ ...base(), transitions: { Go: () => null }, writers: { Go: { by: 'world' } }, cites: { Go: 'l' } }), /x.*Go/);
  assert.throws(() => defineFact({ ...base(), name: '' }), /name/);
  // an initial that needs its arguments names them in initialNeeds and is checked when called, not at definition
  assert.doesNotThrow(() => defineFact({ ...base(), initial: ({ s }) => ({ state: s, values: {} }), initialNeeds: ['s'] }));
  assert.throws(() => defineFact({ ...base(), initial: ({ s }) => ({ state: s, values: {} }) }), /x.*initialNeeds/);
  assert.throws(() => defineFact({ ...base(), initialNeeds: [] }), /x.*initialNeeds/);
  assert.throws(() => defineFact({ ...base(), initialNeeds: 'airborne' }), /x.*initialNeeds/);
  const spec = defineFact(base());
  assert.ok(Object.isFrozen(spec) && Object.isFrozen(spec.transitions) && Object.isFrozen(spec.writers));
});

test('registry: one entry per module, by its name; a duplicate or an undefined module is refused', () => {
  const r = registry('flight', [demo, rulesFake]);
  assert.deepEqual(Object.keys(r).sort(), ['demo', 'rules']);
  assert.ok(Object.isFrozen(r));
  assert.throws(() => registry('flight', [demo, demo]), /demo/);
  assert.throws(() => registry('flight', [{ name: 'raw' }]), /raw/);
  assert.ok(Object.isFrozen(FLIGHT_FACTS) && Object.isFrozen(PLACE_FACTS));
});

test('newFlight: every registered fact at initial, version 0; rules required (DES §5.1)', () => {
  const f = viper();
  assert.deepEqual(f, {
    kind: 'flight', id: 'F1', callsign: 'VIPER11',
    aircraft: { type: 'F16', wake: 'L', equipment: null, military: true },
    beacon: null, bindings: {}, planRef: null, life: { state: 'ACTIVE' },
    facts: { demo: { state: 'IDLE', values: { b: null }, version: 0 }, rules: { state: 'IFR', values: {}, version: 0 } },
  });
  assert.throws(() => viper({ rules: undefined }), /rules/);
  assert.throws(() => viper({ id: '' }), /id/);
  assert.throws(() => viper({ rules: 'XFR' }), /rules.*XFR/);
  assert.throws(() => viper({ init: { nope: {} } }), /nope/);
});

test('newPlace: the named place facts at initial (DES §5.10)', () => {
  const p = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', binding: null, position: null, values: {}, facts: ['lamp'] }, REG);
  assert.deepEqual(p, { kind: 'place', id: 'LTAG/05', placeKind: 'runwayEnd', binding: null, position: null, values: {},
    facts: { lamp: { state: 'OFF', values: {}, version: 0 } } });
  assert.throws(() => newPlace({ id: 'X', placeKind: 'moon', facts: [] }, REG), /moon/);
  assert.throws(() => newPlace({ id: 'X', placeKind: 'field', facts: ['demo'] }, REG), /demo/);
});

test('writeRecord / readRecord round-trip a flight and a place', () => {
  const f = viper({ beacon: '4521', planRef: 'P7' });
  const json = writeRecord(f, REG);
  assert.deepEqual(json.facts.demo, { v: 2, state: 'IDLE', values: { b: null }, version: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(json)), json);
  assert.deepEqual(readRecord(json, REG), f);
  const p = newPlace({ id: 'LTAG', placeKind: 'field', binding: { unit: 7 }, position: { x: 1, z: 2 }, values: { icao: 'LTAG' }, facts: ['lamp'] }, REG);
  assert.deepEqual(readRecord(writeRecord(p, REG), REG), p);
});

test('readRecord: a missing fact starts initial, an unknown key or a newer version is an error (DES §5.9)', () => {
  const json = writeRecord(viper(), REG);
  delete json.facts.demo;
  const r = readRecord(json, REG);
  assert.deepEqual(r.facts.demo, { state: 'IDLE', values: { b: null }, version: 0 });

  const old = writeRecord(viper(), REG);
  old.facts.demo = { v: 1, state: 'BUSY', values: { a: 1 }, version: 4 };
  assert.deepEqual(readRecord(old, REG).facts.demo, { state: 'BUSY', values: { b: 1 }, version: 4 });

  const newer = writeRecord(viper(), REG);
  newer.facts.demo = { v: 3, state: 'IDLE', values: { b: null }, version: 1 };
  assert.match(readRecord(newer, REG).error, /demo.*version 3/);

  const unknown = writeRecord(viper(), REG);
  unknown.facts.zzz = { v: 1, state: 'A', values: {}, version: 0 };
  assert.match(readRecord(unknown, REG).error, /zzz/);
});

test('readRecord: every other wrong shape is an error naming it, never a throw', () => {
  const ok = () => writeRecord(viper(), REG);
  const cases = [
    [(j) => { j.colour = 'red'; }, /colour/],
    [(j) => { j.kind = 'boat'; }, /boat/],
    [(j) => { j.bindings.radio = 1; }, /radio/],
    [(j) => { j.life = { state: 'GONE' }; }, /life.*GONE/],
    [(j) => { j.facts.demo.extra = 1; }, /demo.*extra/],
    [(j) => { j.facts.demo.state = 'NAP'; }, /demo.*NAP/],
    [(j) => { j.facts.demo.values = { b: 'x' }; }, /demo: b is not a number/],
    [(j) => { j.facts.demo.version = -1; }, /demo.*version/],
    [(j) => { j.facts.demo.v = 0; }, /demo.*v/],
    [(j) => { delete j.facts.rules; }, /rules: missing on disk, its initial needs rules/],
  ];
  for (const [edit, want] of cases) {
    const j = ok();
    edit(j);
    const r = readRecord(j, REG);
    assert.match(r.error ?? '', want, `${want}`);
  }
  assert.match(readRecord(null, REG).error, /record/);
  assert.match(readRecord('{}', REG).error, /record/);
  // a stored version with no migration step from it
  const noStepReg = { flight: { ...REG.flight, demo: defineFact({ ...demo, persist: { ...demo.persist, migrate: {} } }) }, place: {} };
  const noStep = writeRecord(viper(), noStepReg);
  noStep.facts.demo = { v: 1, state: 'IDLE', values: { a: 1 }, version: 0 };
  assert.match(readRecord(noStep, noStepReg).error, /demo.*migrat.*1/);
  // a place keeps the facts it was made with: none is added on read, an unknown one is an error
  const p = writeRecord(newPlace({ id: 'LTAG', placeKind: 'field', binding: null, position: null, values: {}, facts: [] }, REG), REG);
  assert.deepEqual(readRecord(p, REG).facts, {});
  p.facts.demo = { v: 2, state: 'IDLE', values: { b: null }, version: 0 };
  assert.match(readRecord(p, REG).error, /demo/);
});

test('emptyWorld', () => {
  assert.deepEqual(emptyWorld(), { flights: {}, places: {}, relations: {}, requests: {} });
  assert.notEqual(emptyWorld(), emptyWorld());
});

test('factTable rejects a row without a cite', (t) => {
  assert.throws(() => factTable(t, demo, [['', ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 2 }]]]), /demo.*row 0.*cite/);
  assert.throws(() => factTable(t, demo, [[undefined, ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 2 }]]]), /cite/);
});

test('factTable runs rows: a state with a values subset, a refusal code or a refusal subset', (t) => {
  factTable(t, demo, [
    ['local', ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 2 }]],
    ['local', ['IDLE', { b: null }], 'start', {}, 'BAD_ARGS'],
    ['local', ['IDLE', { b: null }], 'stop', {}, { refusal: 'BAD_TRANSITION' }],
    ['local', ['BUSY', { b: 2 }], 'stop', {}, ['IDLE']],
  ]);
});

test('factTable fails a wrong row, a mutating transition, an unknown kind, state or code', (t) => {
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'start', { b: 2 }, ['IDLE']]]), /row 0.*BUSY/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 3 }]]]), /row 0/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'start', {}, 'BAD_TRANSITION']]), /row 0.*BAD_ARGS/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'poke', {}, ['IDLE']]]), /row 0.*(read only|frozen|Cannot assign)/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', {}], 'fly', {}, ['IDLE']]]), /row 0.*fly/);
  assert.throws(() => factTable(t, demo, [['local', ['NAP', {}], 'stop', {}, ['IDLE']]]), /row 0.*NAP/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', {}], 'stop', {}, 'NO_SUCH_CODE']]), /row 0.*NO_SUCH_CODE/);
});

test('factTable passes the row ctx over the fixture ctx', (t) => {
  const seen = defineFact({
    name: 'seen', states: ['S'], initial: () => ({ state: 'S', values: {} }),
    transitions: { look: (fact, args, ctx) => ({ state: 'S', values: { sub: ctx.subjectId, now: ctx.now, owner: ctx.lookups.runwayOwner('LTAG') } }) },
    writers: { look: { by: 'world' } }, cites: { look: 'local' }, persist: { version: 1, check: () => null },
  });
  factTable(t, seen, [['local', ['S', {}], 'look', {}, ['S', { sub: 'F9', now: 5, owner: 'LC' }], { subjectId: 'F9', now: 5 }]]);
});

test('deepFreeze freezes nested objects and arrays', () => {
  const o = deepFreeze({ a: { b: [1, { c: 2 }] } });
  assert.ok(Object.isFrozen(o.a.b[1]));
});

test('fixtureLookups: the Incirlik example of DES §6.4', () => {
  const l = fixtureLookups();
  for (const p of ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']) {
    assert.equal(l.isPosition(p), true);
    assert.equal(l.roleOf(p), p);
    assert.equal(l.staffed(p), true);
    assert.deepEqual(l.fieldsOf(p), ['LTAG']);
  }
  assert.equal(l.isPosition('CTR'), false);
  assert.equal(l.roleOf('CTR'), null);
  assert.equal(l.staffed('CTR'), false);
  assert.deepEqual(l.fieldsOf('CTR'), []);
  assert.equal(INCIRLIK_ROUTES.length, 8);
  assert.deepEqual(l.routes('AP').map(r => [r.to, r.when ?? null]), [['LC', null], ['LC', 'SFA'], ['PAR', null]]);
  assert.deepEqual(l.routes('LC').find(r => r.to === 'AP' && r.flow === 'outbound'),
    { from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'AIRBORNE', frequency: 'contact', release: true });
  assert.deepEqual(l.routes('LC').find(r => r.when === 'GO_AROUND'),
    { from: 'LC', to: 'AP', flow: 'inbound', when: 'GO_AROUND', controlAt: 'CHECK_IN' });
  assert.deepEqual(l.routes('PAR'), []);
  assert.equal(l.fieldOf('LTAG/05'), 'LTAG');
  assert.equal(l.fieldOf('LTAG/23'), 'LTAG');
  assert.equal(l.fieldOf('LTAG/17'), null);
  assert.equal(l.towered('LTAG'), true);
  assert.equal(l.towered('LTAF'), false);
  assert.equal(l.movementAreaOwner('LTAG'), 'GC');
  assert.equal(l.runwayOwner('LTAG'), 'LC');
  assert.equal(l.runwayOwner('LTAF'), null);
  assert.equal(l.releaseOwner('LTAG/05'), 'AP');
  assert.equal(l.releaseOwner('LTAG/23'), 'AP');
  assert.equal(l.releaseOwner('LTAG/17'), null);
  assert.equal(l.releaseSwitch('LTAG/05'), 'AUTO');
  assert.equal(l.releaseSwitch('LTAG/17'), null);
  assert.deepEqual(l.luawRules('LTAG/05'), { nightIntersections: [], notVisible: [] });
  assert.equal(l.daylight('LTAG', 0), 'DAY');
  assert.equal(l.track('F1'), null);
  assert.equal(l.inAirspace('F1', 'AP'), false);
  assert.equal(l.planTarget('F1'), null);
  assert.equal(l.isFix('TARSU'), true);
  assert.equal(l.isFix('NOWHERE'), false);
  // routes come back as copies: a caller cannot change the fixture
  l.routes('CD')[0].to = 'LC';
  assert.equal(l.routes('CD')[0].to, 'GC');
});

test('fixtureLookups(over) replaces any member; fixtureCtx counts ids', () => {
  const l = fixtureLookups({ daylight: () => 'NIGHT', staffed: (p) => p !== 'AP' });
  assert.equal(l.daylight('LTAG', 0), 'NIGHT');
  assert.equal(l.staffed('AP'), false);
  assert.equal(l.runwayOwner('LTAG'), 'LC');
  const ctx = fixtureCtx();
  assert.equal(ctx.now, 0);
  assert.deepEqual(ctx.world, emptyWorld());
  assert.equal(ctx.nextId('x'), 'x1');
  assert.equal(ctx.nextId('x'), 'x2');
  assert.equal(ctx.nextId('r'), 'r3');
  assert.equal(fixtureCtx().nextId('x'), 'x1');
  assert.equal(fixtureCtx({ now: 60_000 }).now, 60_000);
});

test('Q1: newFlight hands init[fact] to each initial; a needed argument missing throws naming the fact', () => {
  const make = (init) => newFlight({ id: 'F2', callsign: 'COLT21', rules: 'VFR', init }, REG2);
  const f = make({ wheels: { airborne: true }, holder: { holder: 'CD' } });
  assert.deepEqual(f.facts.wheels, { state: 'UP', values: {}, version: 0 });
  assert.deepEqual(f.facts.holder, { state: 'HELD', values: { holder: 'CD' }, version: 0 });
  assert.deepEqual(make({ wheels: { airborne: false } }).facts.holder, { state: 'NONE', values: { holder: null }, version: 0 });
  assert.throws(() => make({}), /wheels.*airborne/);
  assert.throws(() => make({ wheels: {} }), /wheels.*airborne/);
});

test('Q1: readRecord, a missing fact whose initial needs arguments is an error; one that needs none starts initial', () => {
  const json = writeRecord(newFlight({ id: 'F2', callsign: 'COLT21', rules: 'VFR', init: { wheels: { airborne: false } } }, REG2), REG2);
  const noWheels = structuredClone(json);
  delete noWheels.facts.wheels;
  assert.deepEqual(readRecord(noWheels, REG2), { error: 'record F2: wheels: missing on disk, its initial needs airborne' });
  const noHolder = structuredClone(json);
  delete noHolder.facts.holder;
  assert.deepEqual(readRecord(noHolder, REG2).facts.holder, { state: 'NONE', values: { holder: null }, version: 0 });
});

test('Q4: checkArgs, strict: a required key missing or an unknown key is BAD_ARGS with a detail', () => {
  const spec = { required: ['alt'], optional: ['at'] };
  assert.equal(checkArgs({ alt: 120 }, spec), null);
  assert.equal(checkArgs({ alt: 120, at: 'TARSU' }, spec), null);
  assert.deepEqual(checkArgs({}, spec), { refusal: 'BAD_ARGS', detail: 'missing alt' });
  assert.deepEqual(checkArgs({ alt: undefined }, spec), { refusal: 'BAD_ARGS', detail: 'missing alt' });
  assert.deepEqual(checkArgs({ alt: 120, foo: 1 }, spec), { refusal: 'BAD_ARGS', detail: 'unknown foo' });
  assert.deepEqual(checkArgs(null, spec), { refusal: 'BAD_ARGS', detail: 'args is not an object' });
  assert.deepEqual(checkArgs([], spec), { refusal: 'BAD_ARGS', detail: 'args is not an object' });
  assert.equal(checkArgs({}, {}), null);
  assert.equal(checkArgs({}, { optional: ['x'] }), null);
  assert.deepEqual(checkArgs({ x: 1 }, { required: [] }), { refusal: 'BAD_ARGS', detail: 'unknown x' });
});

test('Q22: a runway place (one pavement, values.ends)', () => {
  const p = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', binding: null, position: null, values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['lamp'] }, REG);
  assert.equal(p.placeKind, 'runway');
  assert.deepEqual(readRecord(writeRecord(p, REG), REG), p);
  assert.throws(() => newPlace({ id: 'R', placeKind: 'runway', values: {}, facts: [] }, REG), /R.*ends/);
  assert.throws(() => newPlace({ id: 'R', placeKind: 'runway', values: { ends: [] }, facts: [] }, REG), /R.*ends/);
  const bad = writeRecord(p, REG);
  bad.values = { ends: 'LTAG/05' };
  assert.match(readRecord(bad, REG).error, /ends/);
});

test('Q2: fixtureCtx carries hat null and source controller, both overridable', () => {
  const ctx = fixtureCtx();
  assert.equal(ctx.hat, null);
  assert.equal(ctx.source, 'controller');
  const w = fixtureCtx({ hat: 'LC', source: 'world' });
  assert.equal(w.hat, 'LC');
  assert.equal(w.source, 'world');
});

test('Q3: the added lookups: runwayEnds, positionsWithRole, departureField; isFix takes over.fixes', () => {
  const l = fixtureLookups();
  assert.deepEqual(l.runwayEnds('LTAG/05'), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(l.runwayEnds('LTAG/23'), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(l.runwayEnds('LTAG/17'), []);
  assert.deepEqual(l.positionsWithRole(ROLES.LC), ['LC']);
  assert.deepEqual(l.positionsWithRole(ROLES.CTR), []);
  assert.deepEqual(l.positionsWithRole('NOT_A_ROLE'), []);
  assert.equal(l.roleOf('PAR'), ROLES.PAR);
  assert.equal(l.departureField('F1'), null);
  const more = fixtureLookups({ fixes: ['ADANA'] });
  assert.equal(more.isFix('ADANA'), true);
  assert.equal(more.isFix('TARSU'), true);
  assert.equal(more.isFix('NOWHERE'), false);
  assert.equal('fixes' in more, false);
  // a role map in `over` changes roleOf and positionsWithRole together
  const assist = fixtureLookups({ roles: { ...Object.fromEntries(['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR'].map(p => [p, ROLES[p]])), LA: ROLES.LC } });
  assert.equal(assist.isPosition('LA'), true);
  assert.equal(assist.staffed('LA'), true);
  assert.deepEqual(assist.positionsWithRole(ROLES.LC), ['LC', 'LA']);
});
