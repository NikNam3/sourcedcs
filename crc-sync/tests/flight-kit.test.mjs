// The flight kit (STATE-MODEL-PLAN-S1 Task 1; docs/wip/DES-STATE-MODEL.md §5.1, §5.9): refusals, defineFact, the
// flight and place records, their persistence and the fact registries. The test helpers and the fixture lookups are
// tested in flight-kit-helpers.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { demo, rulesFake, lamp, wheels, holder } from './helpers/flight-kit-fakes.mjs';

const require = createRequire(import.meta.url);
const { refuse, isRefusal, REFUSALS } = require('../src/flight/refusal.js');
const { defineFact, registry, checkArgs } = require('../src/flight/fact-kit.js');
const { newFlight, newPlace, writeRecord, readRecord } = require('../src/flight/record.js');
const { FLIGHT_FACTS, PLACE_FACTS } = require('../src/flight/facts/index.js');

// The codes of the plan's Task 1, verbatim: a code is added here and in refusal.js together, nowhere else.
const CODES = `STALE_FACT UNKNOWN_SUBJECT SUBJECT_ENDED UNKNOWN_FACT UNKNOWN_KIND BAD_TRANSITION BAD_ARGS REPLACES_EARLIER NOT_WRITER
NOBODY_HOLDS_CONTROL OFFERED_ACCEPT_FIRST RECEIVER_APPROVAL_NEEDED UNKNOWN_TOKEN AMBIGUOUS_TOKEN UNKNOWN_POSITION
UNKNOWN_FIX CHOOSE NO_ROUTE TOO_FAR_AHEAD OTHER_AIRSPACE_NEXT REQUEST_CLOSED NOT_ADDRESSEE NOT_PROPOSER LUAW_CONFLICT LUAW_LC_COMBINED LANDING_CONFLICT
LOW_APPROACH_OVER_LUAW SECOND_LUAW LUAW_NIGHT_INTERSECTION LUAW_NOT_VISIBLE RUNWAY_NOT_OPEN NOT_RELEASED SPEED_INSIDE_5NM SPEED_IN_HOLDING IN_A_HOLD FREQ_CHANGE_RESTRICTED
OTP_NOT_IFR OTP_CLASS_A SVFR_OUTSIDE_SURFACE_AREA HOLD_NEEDS_EFC RELEASE_NOT_STATED NOT_UNDOABLE UNDO_SUPERSEDED
EFFECT_LOOP NO_CREATE_GRANT CALLSIGN_IN_USE CODE_IN_USE CODE_NOT_ASSIGNED OPPOSITE_END_IN_USE
WINDOW_NO_ROOM WINDOW_OVER JETS_WAITING NEAR_COAST NO_WINDOW_OPEN SHIP_NOT_STEADY LANDING_AREA_IN_USE CATAPULTS_IN_USE CASES_DO_NOT_MATCH DECK_IN_USE SHIP_NOT_STEERED STATION_TOO_NEAR SHIP_AIRCRAFT_EXISTS
CATAPULT_NOT_CLEAR CATAPULT_BLOCKED NO_MARSHAL_ALTITUDE NO_APPROACH_TIME RECOVERY_CLOSING DECK_NOT_WORKED NO_ROOM_ON_DECK NO_ELEVATOR LANDING_AREA_FOUL
TANKER_NOT_SWEET TANKER_EMPTY TANKER_GOING_HOME HAWK_TOO_LATE
UNKNOWN_AIRSPACE AIRSPACE_COLD NO_PERMISSION_NEEDED PILOT_UNABLE STILL_AIRBORNE NOTHING_SAID SAY_HI_OR_LO NO_CHART UNABLE_RUNWAY UNABLE_TAXI UNABLE_STAND`.split(/\s+/);

const base = () => ({
  name: 'x', states: ['A'], initial: () => ({ state: 'A', values: {} }),
  transitions: { go: () => ({ state: 'A', values: {} }) }, writers: { go: { by: 'world' } }, cites: { go: '2-1-1' },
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

test('defineFact: acrossReset is true or false, and only on a place fact (ADR 0189)', () => {
  assert.doesNotThrow(() => defineFact({ ...base(), placeKinds: ['field'], acrossReset: true }));
  assert.throws(() => defineFact({ ...base(), placeKinds: ['field'], acrossReset: 'yes' }), /x.*acrossReset/);
  assert.throws(() => defineFact({ ...base(), acrossReset: true }), /x.*acrossReset.*place/);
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
  const [demoF, rulesF] = [demo, rulesFake].map(m => defineFact({ ...m, pilot: Object.fromEntries(Object.keys(m.transitions).map(k => [k, 'NOTHING'])) }));
  const r = registry('flight', [demoF, rulesF]);
  assert.deepEqual(Object.keys(r).sort(), ['demo', 'rules']);
  assert.ok(Object.isFrozen(r));
  assert.throws(() => registry('flight', [demoF, demoF]), /demo.*twice/);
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

test('readRecord: bindings.byHand is only true and only beside a track (S5; STATE-MODEL-PLAN-S2 Task 10)', () => {
  const withBindings = (bindings) => ({ ...writeRecord(viper(), REG), bindings });
  const hand = readRecord(withBindings({ track: '17', byHand: true }), REG);
  assert.deepEqual(hand.bindings, { track: '17', byHand: true });
  assert.match(readRecord(withBindings({ byHand: true }), REG).error, /bindings: byHand without a track/);
  assert.match(readRecord(withBindings({ track: '17', byHand: false }), REG).error, /bindings: byHand is only true/);
  assert.match(readRecord(withBindings({ track: '' }), REG).error, /bindings: track is not an id/);
  assert.match(readRecord(withBindings({ radar: '17' }), REG).error, /radar/);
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
    // DES §5.9 (final review 1 #7): every field typed
    [(j) => { j.life = { state: 'ENDED', reason: 42 }; }, /life: reason/],
    [(j) => { j.life = { state: 'ENDED', reason: 'JOINED', lead: '' }; }, /life: lead/],
    [(j) => { j.aircraft.type = { x: 1 }; }, /aircraft: type/],
    [(j) => { j.aircraft.wake = 3; }, /aircraft: wake/],
    [(j) => { j.bindings.track = { id: 1 }; }, /bindings: track/],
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
