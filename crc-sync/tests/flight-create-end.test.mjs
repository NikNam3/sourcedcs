// Create and end a flight in the engine (STATE-MODEL-PLAN-S2 Task 2; docs/wip/DES-STATE-MODEL.md §5.1 life, §5.6, §7;
// S3, S4, S7; questions.md Q10-Q15, Q42). A create makes one record (one `record` change), control HELD by the making
// hat or the posting target (S3); an end ends the record, withdraws its open requests and ends every relation it is a
// party of, in one item; undo removes the record or reopens it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { engineWorld, engineCtx, entry, relEntry, step, refused, undoStep, factIs, contentOf, refsOf } from './helpers/flight-engine-world.mjs';

const require = createRequire(import.meta.url);
const { undo } = require('../src/flight/engine/undo.js');
const { RELATIONS } = require('../src/flight/relations/index.js');
const surface = require('../src/flight/facts/surface.js');
const { base } = require('../src/flight/facts/surface-values.js');

const create = (hats, spec) => {
  const list = Array.isArray(hats) ? hats : [hats];
  return { source: 'controller', hat: list[0], sessionHats: list, create: spec };
};
const worldCreate = (spec) => ({ source: 'world', create: spec });
const end = (hats, subjectId, reason = 'DROPPED') => {
  const list = Array.isArray(hats) ? hats : [hats];
  return { source: 'controller', hat: list[0], sessionHats: list, end: { subjectId, reason } };
};
const worldEnd = (subjectId, reason) => ({ source: 'world', end: { subjectId, reason } });

const VIPER = { callsign: ' viper11 ', rules: 'IFR', airborne: false };

/** refused, naming the row's reason when it fails. */
function refusedFor(why, world, input, ctx, code) {
  try {
    return refused(world, input, ctx, code);
  } catch (e) {
    e.message = `${why}: ${e.message}`;
    throw e;
  }
}

function undoRefused(world, item, hat, ctx, code) {
  const before = structuredClone(world);
  const got = undo(deepFreeze(world), deepFreeze(item), hat, ctx);
  assert.equal(got.refusal, code, JSON.stringify(got));
  assert.deepStrictEqual(world, before);
  return got;
}

test('create by CD makes a HELD flight: one record change, every fact at version 0 (S3; DES §5.1; Q12)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld();
  const got = step(w0, create('CD', VIPER), ctx);
  const fl = got.world.flights.f101;
  assert.equal(fl.callsign, 'VIPER11');
  assert.deepStrictEqual(fl.life, { state: 'ACTIVE' });
  assert.equal(fl.planRef, null);
  factIs(got.world, 'f101', 'control', 'HELD', { holder: 'CD' });
  factIs(got.world, 'f101', 'surface', 'PARKED');
  factIs(got.world, 'f101', 'rules', 'IFR');
  factIs(got.world, 'f101', 'plan', 'NONE');
  for (const [name, f] of Object.entries(fl.facts)) assert.equal(f.version, 0, name);
  assert.deepStrictEqual(refsOf(got.item), ['record f101']);
  assert.deepStrictEqual(got.item.changes[0].from, null);
  assert.deepStrictEqual(got.item.changes[0].to, fl);
  assert.deepStrictEqual([got.item.source, got.item.hat, got.item.cause], ['controller', 'CD', { subjectId: 'f101', kind: 'create' }]);
});

test('a create says whether the aircraft is airborne, with no default (Q13; DES §5.2 surface)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld();
  const got = step(w0, create('CD', { callsign: 'COBRA21', rules: 'VFR', airborne: true,
    aircraft: { type: 'F16', wake: 'L', military: true }, beacon: '4321' }), ctx);
  factIs(got.world, 'f101', 'surface', 'AIRBORNE');
  factIs(got.world, 'f101', 'control', 'HELD', { holder: 'CD' });
  assert.deepStrictEqual(got.world.flights.f101.aircraft, { type: 'F16', wake: 'L', equipment: null, military: true });
  assert.equal(got.world.flights.f101.beacon, '4321');
  for (const [why, spec] of [
    ['airborne is required (Q13)', { callsign: 'COBRA21', rules: 'IFR' }],
    ['airborne is a boolean', { callsign: 'COBRA21', rules: 'IFR', airborne: 'no' }],
    ['rules is IFR VFR SVFR (DES §5.2 rules)', { callsign: 'COBRA21', rules: 'DVFR', airborne: false }],
    ['a callsign is text', { callsign: '  ', rules: 'IFR', airborne: false }],
    ['unknown key', { callsign: 'COBRA21', rules: 'IFR', airborne: false, holder: 'CD' }],
    ['unknown aircraft key', { callsign: 'COBRA21', rules: 'IFR', airborne: false, aircraft: { tail: 'x' } }],
    ['a beacon code is four octal digits (5-2-1)', { callsign: 'COBRA21', rules: 'IFR', airborne: false, beacon: '1289' }],
  ]) refusedFor(why, w0, create('CD', spec), ctx, 'BAD_ARGS');
});

test('create without the grant is NO_CREATE_GRANT; a hat the session does not hold is UNKNOWN_POSITION (DES §5.6, S1)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld();
  refused(w0, create('GC', VIPER), ctx, 'NO_CREATE_GRANT');
  refused(w0, { ...create('CD', VIPER), sessionHats: ['GC'] }, ctx, 'UNKNOWN_POSITION');
});

test('callsign in use by another ACTIVE flight is CALLSIGN_IN_USE, case-blind; an ENDED one frees it (local)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ ended: ['f2'] });
  const got = refused(w0, create('CD', { callsign: ' csf1', rules: 'IFR', airborne: false }), ctx, 'CALLSIGN_IN_USE');
  assert.deepStrictEqual([got.heldBy, got.detail, got.subjectId], ['f1', 'CSF1', undefined]);
  refused(w0, worldCreate({ callsign: 'Csf3', rules: 'IFR', planRef: 'dd1801/7', holder: 'CD', plan: 'FILED' }), ctx, 'CALLSIGN_IN_USE');
  const free = step(w0, create('CD', { callsign: 'CSF2', rules: 'IFR', airborne: false }), ctx);
  assert.equal(free.world.flights.f101.callsign, 'CSF2');
});

test('a create with a beacon another flight holds is CODE_IN_USE, a world posting too; a free or shared one is taken (ADR 0175 §7; Q35)', () => {
  // f1's beacon is 4001 (engineWorld); world-reads.js codeHeldBy reads the world the create is made in (R2 M6)
  const ctx = engineCtx();
  const w0 = engineWorld();
  const got = refused(w0, create('CD', { ...VIPER, beacon: '4001' }), ctx, 'CODE_IN_USE');
  assert.equal(got.detail, '4001 is held by f1');
  refused(w0, worldCreate({ callsign: 'VIPER12', rules: 'IFR', planRef: 'dd1801/7', holder: 'CD', plan: 'FILED', beacon: '4001' }),
    ctx, 'CODE_IN_USE');
  const beaconOf = (got) => got.world.flights[got.item.cause.subjectId].beacon;
  assert.equal(beaconOf(step(w0, create('CD', { ...VIPER, beacon: '4321' }), ctx)), '4321');
  assert.equal(beaconOf(step(w0, create('CD', { ...VIPER, beacon: null }), ctx)), null);
});

test('a controller\'s beacon the aircraft selects itself is CODE_NOT_ASSIGNED; 7700 is taken; a posted plan is never refused for it (JO 7110.65BB 5-2-3..5-2-6)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld();
  for (const code of ['7400', '7500', '7600', '7777', '0000']) {
    const got = refused(w0, create('CD', { ...VIPER, beacon: code }), ctx, 'CODE_NOT_ASSIGNED');
    assert.match(got.detail, new RegExp(`^${code} `));
  }
  const beaconOf = (got) => got.world.flights[got.item.cause.subjectId].beacon;
  assert.equal(beaconOf(step(w0, create('CD', { ...VIPER, beacon: '7700' }), ctx)), '7700');
  const posted = step(w0, worldCreate({ callsign: 'VIPER12', rules: 'IFR', planRef: 'dd1801/7', holder: 'CD', plan: 'FILED', beacon: '7600' }), ctx);
  assert.equal(beaconOf(posted), '7600', 'the plan posts; nothing the controller typed');
});

test('world create files the plan in the same item: plan FILED, planRef dd1801/7, control HELD by the target (H193, S3, S4)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld();
  const got = step(w0, worldCreate({ callsign: 'COBRA21', rules: 'IFR', planRef: 'dd1801/7', holder: 'CD', plan: 'FILED' }), ctx);
  const fl = got.world.flights.f101;
  assert.equal(fl.planRef, 'dd1801/7');
  factIs(got.world, 'f101', 'plan', 'FILED', { planRef: 'dd1801/7' });
  assert.equal(fl.facts.plan.version, 1);
  factIs(got.world, 'f101', 'control', 'HELD', { holder: 'CD' });
  factIs(got.world, 'f101', 'surface', 'PARKED');
  assert.deepStrictEqual(refsOf(got.item), ['record f101']);
  assert.deepStrictEqual(got.item.changes[0].to, fl);
  assert.deepStrictEqual([got.item.source, got.item.hat, got.item.cause], ['world', null, { subjectId: 'f101', kind: 'create' }]);
  for (const [why, spec, code] of [
    ['a posting names its plan', { callsign: 'COBRA21', rules: 'IFR', holder: 'CD', plan: 'FILED' }, 'BAD_ARGS'],
    ['a posting starts FILED', { callsign: 'COBRA21', rules: 'IFR', planRef: 'dd1801/7', holder: 'CD', plan: 'ACTIVE' }, 'BAD_ARGS'],
    ['the target is a Position', { callsign: 'COBRA21', rules: 'IFR', planRef: 'dd1801/7', holder: 'ZZ', plan: 'FILED' }, 'UNKNOWN_POSITION'],
  ]) refusedFor(why, w0, worldCreate(spec), ctx, code);
});

test("a controller's create with a planRef (the server's adopt) files the plan too (Q13; H193)", () => {
  const ctx = engineCtx();
  const w0 = engineWorld();
  const got = step(w0, create('CD', { ...VIPER, planRef: 'dd1801/9' }), ctx);
  factIs(got.world, 'f101', 'plan', 'FILED', { planRef: 'dd1801/9' });
  assert.equal(got.world.flights.f101.planRef, 'dd1801/9');
  assert.deepStrictEqual(refsOf(got.item), ['record f101']);
});

/**
 * f1 held by AP with every relation kind on it and two open requests: a control offer to PAR and the point-out's
 * request to LC. f2 joined f1's formation; f3 follows f1.
 */
function busyWorld(ctx) {
  let w = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] },
    f2: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] }, f3: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const go = (input) => { w = step(w, input, ctx).world; };
  go(relEntry(w, 'AP', 'f1', 'pointOut', 'propose', { to: 'LC' }));
  go(relEntry(w, 'AP', 'f1', 'visualSep', 'apply', { traffic: 'f3', by: 'pilot' }));
  go(relEntry(w, 'AP', 'f1', 'marsa', 'record', { flights: ['f3'] }));
  go(relEntry(w, 'AP', 'f3', 'follow', 'issue', { traffic: 'f1' }));
  go(relEntry(w, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }));
  go(entry(w, 'AP', 'f1', 'control', 'offer', { to: 'PAR' }));
  return w;
}

const ofKind = (world, kind) => Object.values(world.relations).filter(r => r.kind === kind);

test('end by the holder withdraws its requests and ends its relations, in one item (DES §5.1 life; Q10, Q12)', () => {
  const ctx = engineCtx();
  const w0 = busyWorld(ctx);
  const open = Object.values(w0.requests).filter(r => r.state === 'OPEN').map(r => r.id).sort();
  assert.equal(open.length, 2);
  assert.equal(w0.flights.f2.life.state, 'ENDED');
  const got = step(w0, end('AP', 'f1'), ctx);
  const w = got.world;
  assert.deepStrictEqual(w.flights.f1.life, { state: 'ENDED', reason: 'DROPPED' });
  for (const id of open) assert.equal(w.requests[id].state, 'WITHDRAWN', id);
  assert.deepStrictEqual(ofKind(w, 'pointOut').map(r => [r.state, r.values.reason]), [['ENDED', 'flightEnded']]);
  assert.deepStrictEqual(ofKind(w, 'marsa').map(r => r.state), ['TERMINATED']);
  assert.deepStrictEqual(ofKind(w, 'visualSep').map(r => r.state), ['ENDED']);
  assert.deepStrictEqual(ofKind(w, 'follow').map(r => r.state), ['ENDED']);
  // 2-1-13: the formation was one flight; it ends with the lead and makes no records, the member stays JOINED
  assert.deepStrictEqual(ofKind(w, 'formation').map(r => r.state), ['ENDED']);
  assert.deepStrictEqual(w.flights.f2.life, w0.flights.f2.life);
  assert.equal(Object.keys(w.flights).length, Object.keys(w0.flights).length);
  assert.deepStrictEqual(got.item.cause, { subjectId: 'f1', kind: 'end', reason: 'DROPPED' });
  assert.deepStrictEqual([got.item.source, got.item.hat], ['controller', 'AP']);
  const refs = refsOf(got.item);
  assert.ok(refs.includes('life f1'));
  for (const id of open) assert.ok(refs.includes(`request ${id}`), id);
  assert.equal(refs.filter(r => r.startsWith('relation ')).length, 5);
  // the other flights are untouched; f3 is still held
  factIs(w, 'f3', 'control', 'HELD', { holder: 'AP' });
});

test('every relation module says how it ends when a party flight ends (Q10)', () => {
  for (const [kind, mod] of Object.entries(RELATIONS)) assert.equal(typeof mod.onFlightEnded, 'function', kind);
});

test('end by another Position while held is NOT_WRITER by the holder; with control NONE NOBODY_HOLDS_CONTROL (Q11)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] } });
  assert.equal(refused(w0, end('LC', 'f1'), ctx, 'NOT_WRITER').by, 'AP');
  refused(w0, end('LC', 'f2'), ctx, 'NOBODY_HOLDS_CONTROL');
  const agreed = engineWorld({ f1: { control: ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' },
    route: { from: 'AP', to: 'LC', flow: 'inbound' }, trigger: 'CHECK_IN' }] } });
  // Q11: during TRANSFER_AGREED the end stays the holder's
  assert.equal(refused(agreed, end('LC', 'f1'), ctx, 'NOT_WRITER').by, 'AP');
  step(agreed, end('AP', 'f1'), ctx);
  refused(w0, { ...end('AP', 'f1'), sessionHats: ['LC'] }, ctx, 'UNKNOWN_POSITION');
  refused(w0, end('AP', 'f1', 'NO_PARTY'), ctx, 'BAD_ARGS');
  refused(w0, end('AP', 'f9'), ctx, 'UNKNOWN_SUBJECT');
  refused(engineWorld({ ended: ['f1'] }), end('AP', 'f1'), ctx, 'SUBJECT_ENDED');
});

test('with control NONE a Position the flight is visible to may end it; anyone else NOT_WRITER (DES §5.1 "dropped by hand"; Q11 a)', () => {
  const ctx = engineCtx();
  // nobody holds control; LC is a party through the frequency (2-1-17), AP through an open request to it (DES §5.4)
  const w0 = engineWorld({ f1: { frequency: ['ON_FREQUENCY', { position: 'LC', mode: 'CONTACT' }] } });
  const got = step(w0, end('LC', 'f1'), ctx);
  assert.deepStrictEqual(got.world.flights.f1.life, { state: 'ENDED', reason: 'DROPPED' });
  assert.equal(refused(w0, end('OPS', 'f1'), ctx, 'NOT_WRITER').by, 'LC');
  const asked = engineWorld({ f1: { frequency: ['ON_FREQUENCY', { position: 'LC', mode: 'CONTACT' }] },
    requests: [{ id: 'r9', subjectId: 'f1', fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system', to: 'AP',
      restrictions: null, state: 'OPEN', basedOnVersion: 0 }] });
  assert.deepStrictEqual(refused(asked, end('OPS', 'f1'), ctx, 'NOT_WRITER').candidates, ['AP', 'LC']);
  const byAp = step(asked, end('AP', 'f1'), ctx);
  assert.equal(byAp.world.requests.r9.state, 'WITHDRAWN');
  // a flight nobody is a party of
  refused(w0, end('LC', 'f2'), ctx, 'NOBODY_HOLDS_CONTROL');
});

test('the world ends a record with its reasons; PURGED moves the plan FILED -> PURGED in the same item (Q15; AIM 5-1-13)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { plan: ['FILED', { planRef: 'dd1801/7' }] } });
  for (const reason of ['NO_PARTY', 'PLAN_GONE', 'REROUTED', 'MISSION_RESET', 'LEFT_AREA']) {
    const got = step(w0, worldEnd('f1', reason), ctx);
    assert.deepStrictEqual(got.world.flights.f1.life, { state: 'ENDED', reason });
    assert.deepStrictEqual([got.item.source, got.item.hat, got.item.cause], ['world', null, { subjectId: 'f1', kind: 'end', reason }]);
  }
  const purged = step(w0, worldEnd('f1', 'PURGED'), ctx);
  factIs(purged.world, 'f1', 'plan', 'PURGED', { planRef: 'dd1801/7' });
  assert.deepStrictEqual(refsOf(purged.item).sort(), ['fact f1 plan', 'life f1']);
  refused(engineWorld(), worldEnd('f1', 'PURGED'), ctx, 'BAD_TRANSITION');
  for (const reason of ['DROPPED', 'JOINED', 'PARKED', 'GONE']) refused(w0, worldEnd('f1', reason), ctx, 'BAD_ARGS');
});

test('an end closes an ACTIVE or AWAITING_CANCEL plan in the same item, but not for PLAN_GONE, REROUTED, PURGED; FILED stays (local, DES §5.1; AIM 5-1-15)', () => {
  const ctx = engineCtx();
  const open = [['ACTIVE', { planRef: 'dd1801/7' }], ['AWAITING_CANCEL', { planRef: 'dd1801/7', arrivalAt: 900 }]];
  for (const plan of open) {
    const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'CD' }], plan } });
    const ends = [['DROPPED', end('CD', 'f1')], ['NO_PARTY', worldEnd('f1', 'NO_PARTY')],
      ['MISSION_RESET', worldEnd('f1', 'MISSION_RESET')]];   // end review R3a C1: a reset closes the plan too
    for (const [reason, input] of ends) {
      const got = step(w0, input, ctx);
      factIs(got.world, 'f1', 'plan', 'CLOSED', plan[1]);
      assert.deepStrictEqual([refsOf(got.item).sort(), got.world.flights.f1.life], [['fact f1 plan', 'life f1'], { state: 'ENDED', reason }]);
      // the outbox sent `closed`: the drop is no longer undone (end review R3a I1 (a); flight-undo.test.mjs)
      if (input.source === 'controller') {
        assert.deepStrictEqual(undo(got.world, got.item, 'CD', ctx), { refusal: 'UNDO_SUPERSEDED', detail: 'plan dd1801/7 is closed at the SOT' });
      }
    }
    for (const reason of ['PLAN_GONE', 'REROUTED']) factIs(step(w0, worldEnd('f1', reason), ctx).world, 'f1', 'plan', plan[0], plan[1]);
    // row 29: parked after a landing no row closed the plan on (an untowered field, a landing without a runway end)
    const landedThere = engineWorld({ f1: { control: ['HELD', { holder: 'GC' }], plan,
      surface: ['LANDED', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } });
    const parked = step(landedThere, entry(landedThere, 'GC', 'f1', 'surface', 'park'), ctx);
    factIs(parked.world, 'f1', 'plan', 'CLOSED', plan[1]);
    assert.equal(parked.world.flights.f1.life.reason, 'PARKED');
  }
  const filed = engineWorld({ f1: { control: ['HELD', { holder: 'CD' }], plan: ['FILED', { planRef: 'dd1801/7' }] } });
  const dropped = step(filed, end('CD', 'f1'), ctx);
  factIs(dropped.world, 'f1', 'plan', 'FILED', { planRef: 'dd1801/7' });
  assert.deepStrictEqual(refsOf(dropped.item), ['life f1']);
});

test('undo create removes the record, whatever binding the store wrote since (DES §7; S5; Q14)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld();
  const made = step(w0, create('CD', VIPER), ctx);
  const bound = structuredClone(made.world);
  bound.flights.f101.bindings = { track: 't7' };
  const un = undoStep(bound, made.item, 'CD', ctx);
  assert.equal(Object.hasOwn(un.world.flights, 'f101'), false);
  assert.deepStrictEqual(un.world, w0);
  assert.deepStrictEqual(un.item.cause, { undo: made.item.id });
  // a later entry on the flight supersedes the create (H95)
  const taxi = step(made.world, entry(made.world, 'GC', 'f101', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), ctx);
  undoRefused(taxi.world, made.item, 'CD', ctx, 'UNDO_SUPERSEDED');
});

test('undo end reopens the flight, its requests and its relations (DES §7; S7)', () => {
  const ctx = engineCtx();
  const w0 = busyWorld(ctx);
  const ended = step(w0, end('AP', 'f1'), ctx);
  const un = undoStep(ended.world, ended.item, 'AP', ctx);
  assert.deepStrictEqual(contentOf(un.world), contentOf(w0));
  assert.deepStrictEqual(un.world.flights.f1.life, { state: 'ACTIVE' });
});

test('undo of an end is UNDO_SUPERSEDED once another ACTIVE flight holds the callsign (Q14)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'CD' }] } });
  const ended = step(w0, end('CD', 'f1'), ctx);
  const again = step(ended.world, create('CD', { callsign: 'csf1', rules: 'VFR', airborne: false }), ctx);
  const got = undoRefused(again.world, ended.item, 'CD', ctx, 'UNDO_SUPERSEDED');
  assert.match(got.detail, /CSF1/);
});

const landed = (over = {}) => engineWorld({ f1: { control: ['HELD', { holder: 'GC' }],
  surface: ['LANDED', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }], ...over } });

test('PRK after a landing ends the record, reason PARKED, in the same item; undo reopens it (Q42 b; DES §5.1; S7)', () => {
  const ctx = engineCtx();
  const w0 = landed();
  const got = step(w0, entry(w0, 'GC', 'f1', 'surface', 'park'), ctx);
  factIs(got.world, 'f1', 'surface', 'PARKED');
  assert.deepStrictEqual(got.world.flights.f1.life, { state: 'ENDED', reason: 'PARKED' });
  assert.deepStrictEqual(refsOf(got.item).sort(), ['fact f1 surface', 'life f1']);
  assert.deepStrictEqual(got.item.cause, { subjectId: 'f1', fact: 'surface', kind: 'park' });
  const un = undoStep(got.world, got.item, 'GC', ctx);
  assert.deepStrictEqual(contentOf(un.world), contentOf(w0));
  // the world's park after the landing too
  const ev = step(w0, { source: 'world', subjectId: 'f1', fact: 'surface', kind: 'park', args: {} }, ctx);
  assert.equal(ev.world.flights.f1.life.reason, 'PARKED');
});

test('PRK after a landing and a taxi (and a hold short on the way in) ends the record; a departure back at the ramp does not (Q42)', () => {
  const ctx = engineCtx();
  let w = landed();
  w = step(w, entry(w, 'GC', 'f1', 'surface', 'taxi', { route: ['A'], holdShort: ['LTAG/23'] }), ctx).world;
  factIs(w, 'f1', 'surface', 'TAXIING', { afterLanding: true });
  w = step(w, { source: 'world', subjectId: 'f1', fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/23' } }, ctx).world;
  factIs(w, 'f1', 'surface', 'HOLDING_SHORT', { afterLanding: true });
  w = step(w, entry(w, 'GC', 'f1', 'surface', 'taxi', { route: ['B'], holdShort: [] }), ctx).world;
  factIs(w, 'f1', 'surface', 'TAXIING', { afterLanding: true });
  const parked = step(w, entry(w, 'GC', 'f1', 'surface', 'park', { field: 'LTAG' }), ctx);
  assert.deepStrictEqual(parked.world.flights.f1.life, { state: 'ENDED', reason: 'PARKED' });

  let d = engineWorld({ f1: { control: ['HELD', { holder: 'GC' }] } });
  d = step(d, entry(d, 'GC', 'f1', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), ctx).world;
  factIs(d, 'f1', 'surface', 'TAXIING', { afterLanding: false });
  const back = step(d, entry(d, 'GC', 'f1', 'surface', 'park', { field: 'LTAG' }), ctx);
  assert.deepStrictEqual(back.world.flights.f1.life, { state: 'ACTIVE' });
  // the way in is a taxi's: stored anywhere else, the surface is refused (DES §5.9 strict read)
  assert.equal(surface.persist.check({ state: 'TAXIING', values: base({ taxiRoute: ['A'], afterLanding: true }) }), null);
  for (const state of ['PARKED', 'LANDED', 'LUAW']) {
    assert.match(String(surface.persist.check({ state, values: base({ runwayEnd: 'LTAG/05', landingType: state === 'LANDED' ? 'FULL_STOP' : null,
      afterLanding: true, ...(state === 'PARKED' ? { runwayEnd: null } : {}) }) })), /afterLanding/, state);
  }
});
