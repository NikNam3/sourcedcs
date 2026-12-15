// Stage-1 leftovers in the pure machines (STATE-MODEL-PLAN-S2 Task 1; rulings S8-S12; questions.md Q1-Q9). Every entry
// here goes through the grammar router and the engine as a controller's typed text would (parseEntry, then apply), so
// the words, the writer rules and the effects are tested together. Each test names its cite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx, event, step, onlyOpen, factIs } from './helpers/flight-engine-world.mjs';
import { fixtureCtx, twoFieldLookups } from './helpers/flight-lookups.mjs';
import { factTable, deepFreeze } from './helpers/flight-kit.mjs';
import { withFlight } from './helpers/flight-grammar-table.mjs';
import { agreed } from './helpers/flight-authority-world.mjs';

const require = createRequire(import.meta.url);
const { parseEntry, tokensFor } = require('../src/flight/grammar/index.js');
const { apply } = require('../src/flight/engine/apply.js');
const { isRefusal } = require('../src/flight/refusal.js');
const { newPlace } = require('../src/flight/record.js');
const speed = require('../src/flight/facts/speed.js');
const clearance = require('../src/flight/facts/clearance.js');
const { ROWS } = require('../src/flight/effects/index.js');

/** The engine ctx over the two-field lookups (LTAG and LTAN, P1). */
function twoFieldCtx(over = {}) {
  let n = 100;
  return fixtureCtx({ lookups: twoFieldLookups(over), now: 1000, nextId: (prefix) => `${prefix}${++n}` });
}

/** The Input the client would send for typed `text` on `subjectId`, or the grammar's refusal. */
function typed(world, hats, subjectId, text, ctx) {
  const [hat] = hats;
  const parsed = parseEntry(text, { ...ctx, world, subjectId, hat, source: 'controller' });
  if (isRefusal(parsed)) return parsed;
  const input = { source: 'controller', hat, sessionHats: hats, subjectId, ...parsed };
  if (parsed.fact !== undefined) {
    const record = world.flights[subjectId] ?? world.places[subjectId];
    return { ...input, basedOnVersion: record.facts[parsed.fact].version };
  }
  if (parsed.relationId !== undefined) return { ...input, basedOnVersion: world.relations[parsed.relationId].version };
  return input;
}

/** Typed text applied: `{ world, item }` or a refusal (grammar or engine). */
function run(world, hats, subjectId, text, ctx) {
  const input = typed(world, hats, subjectId, text, ctx);
  return isRefusal(input) ? input : apply(deepFreeze(world), deepFreeze(input), ctx);
}

/** run, which must apply. */
function ok(world, hats, subjectId, text, ctx) {
  const got = run(world, hats, subjectId, text, ctx);
  if (isRefusal(got)) assert.fail(`${text}: refused ${JSON.stringify(got)}`);
  return got;
}

/** run, which must refuse with `code` (and the keys of `extra`). */
function no(world, hats, subjectId, text, ctx, code, extra = {}) {
  const got = run(world, hats, subjectId, text, ctx);
  assert.ok(isRefusal(got), `${text}: expected ${code}, got ${JSON.stringify(got.item ?? got)}`);
  assert.equal(got.refusal, code, `${text}: ${JSON.stringify(got)}`);
  for (const [k, v] of Object.entries(extra)) assert.deepStrictEqual(got[k], v, `${text}: ${k} of ${JSON.stringify(got)}`);
  return got;
}

/** A world with the runway-end place `end` carrying its release switch (DES §6.2). */
function withSwitch(world, end, state = 'AUTO') {
  const w = structuredClone(world);
  w.places[end] = newPlace({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
  w.places[end].facts.releaseSwitch.state = state;
  return w;
}

const HS23 = ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }];
const openTo = (world, to) => Object.values(world.requests).filter(r => r.to === to && ['OPEN', 'STANDING_BY'].includes(r.state));

test('S11: the named runway decides the writer for every runway kind (Q4 rules 1, 2; 3-9-4, 3-9-10, 3-10-5)', () => {
  const ctx = twoFieldCtx();
  const w0 = engineWorld({ f1: { surface: HS23, control: ['HELD', { holder: 'LC' }] }, f2: { surface: ['AIRBORNE'] } });
  // rule 2: on the ground at LTAG, nobody lines it up or clears it off LTAN's runway
  no(w0, ['PAR_TWR'], 'f1', 'W LTAN/05', ctx, 'BAD_ARGS');
  no(w0, ['LC'], 'f1', 'TO LTAN/05', ctx, 'BAD_ARGS');
  no(w0, ['LC'], 'f1', 'HS LTAN/05', ctx, 'BAD_ARGS');
  no(w0, ['GC'], 'f1', 'T A LTAN/05', ctx, 'BAD_ARGS');
  ok(w0, ['LC'], 'f1', 'TO 23', ctx);
  // rule 1: an airborne arrival's landing clearance is the named runway's tower's (S11: a divert)
  const cl = ok(w0, ['PAR_TWR'], 'f2', 'LD LTAN/05', ctx);
  factIs(cl.world, 'f2', 'surface', 'CLEARED_TO_LAND', { runwayEnd: 'LTAN/05' });
  no(w0, ['LC'], 'f2', 'LD LTAN/05', ctx, 'NOT_WRITER', { by: 'PAR_TWR' });
  const divert = ok(cl.world, ['LC'], 'f2', 'LD LTAG/05', ctx);
  factIs(divert.world, 'f2', 'surface', 'CLEARED_TO_LAND', { runwayEnd: 'LTAG/05' });
  ok(w0, ['PAR_TWR'], 'f2', 'CONT LTAN/23', ctx);
});

test('S11 binds a taxiing or parked flight too: its field is the end\'s, the hold-short list\'s, the plan\'s (R1 I2; 3-9-4)', () => {
  const ctx = twoFieldCtx({ filedPlan: (id) => (id === 'f2' ? { departure: 'LTAG', destination: null } : null) });
  const taxiing = ['TAXIING', { taxiRoute: ['A'], holdShort: ['LTAG/23'] }];
  const w0 = engineWorld({ f1: { surface: taxiing, control: ['HELD', { holder: 'LC' }] },
    f2: { surface: ['PARKED'], control: ['HELD', { holder: 'GC' }] } });
  // the probe: LTAN's tower lines up (or clears off) its own runway a flight taxiing at LTAG
  no(w0, ['PAR_TWR'], 'f1', 'W LTAN/05', ctx, 'BAD_ARGS');
  no(w0, ['PAR_TWR'], 'f1', 'TO LTAN/05', ctx, 'BAD_ARGS');
  no(w0, ['LC'], 'f1', 'W LTAN/05', ctx, 'BAD_ARGS');
  // a bare token is the field the flight is at, not the hat's: LTAG/05, which is LC's runway
  no(w0, ['PAR_TWR'], 'f1', 'W 05', ctx, 'NOT_WRITER', { by: 'LC' });
  factIs(ok(w0, ['LC'], 'f1', 'W 05', ctx).world, 'f1', 'surface', 'LUAW', { runwayEnd: 'LTAG/05' });
  // a parked flight is at its departure field (Q26): LTAN's tower does not taxi it to LTAN's runway
  no(w0, ['PAR_TWR'], 'f2', 'T @LTAN A LTAN/05', ctx, 'BAD_ARGS');
  no(w0, ['GC'], 'f2', 'T A LTAN/05', ctx, 'BAD_ARGS');
  factIs(ok(w0, ['GC'], 'f2', 'T A 23', ctx).world, 'f2', 'surface', 'TAXIING', { holdShort: ['LTAG/23'] });
});

test('M7c: the world\'s airborne off no runway end keeps the field the flight was at (R1 I2; Q26)', () => {
  const ctx = engineCtx({ filedPlan: (id) => (id === 'f2' ? { departure: 'LTAG', destination: null } : null) });
  const w0 = engineWorld({ f1: { surface: ['TAXIING', { taxiRoute: ['A'], holdShort: ['LTAG/23'] }] }, f2: { surface: ['PARKED'] },
    f3: { surface: ['TAXIING', { taxiRoute: ['A'], afterLanding: true }] } });
  factIs(step(w0, event('f1', 'surface', 'airborne'), ctx).world, 'f1', 'surface', 'AIRBORNE', { departedFrom: 'LTAG' });
  factIs(step(w0, event('f2', 'surface', 'airborne'), ctx).world, 'f2', 'surface', 'AIRBORNE', { departedFrom: 'LTAG' });
  // in from a landing, with no end and no hold-short list: the field is not known (never the plan's departure field)
  factIs(step(w0, event('f3', 'surface', 'airborne'), ctx).world, 'f3', 'surface', 'AIRBORNE', { departedFrom: null });
});

test('S12: switch to REQUIRED takes the standing release back and asks the owner (4-3-4 b; H202; Q1, Q2)', () => {
  const ctx = engineCtx();
  const w0 = withSwitch(engineWorld({
    f1: { surface: HS23, clearance: ['CLEARED'] },
    f2: { surface: HS23, clearance: ['RELEASED', { release: 'REL', standing: true, runwayEnd: 'LTAG/23' }] },
    f3: { surface: ['LUAW', { runwayEnd: 'LTAG/23' }], clearance: ['RELEASED', { release: 'REL' }] },
  }), 'LTAG/23');
  // AP's own session holds the release owner; the requests are on other subjects than the place it typed on (Q1)
  const rqd = ok(w0, ['AP'], 'LTAG/23', 'HFR', ctx);
  assert.equal(rqd.world.places['LTAG/23'].facts.releaseSwitch.state, 'REQUIRED');
  factIs(rqd.world, 'f1', 'clearance', 'HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/23', standing: false });
  factIs(rqd.world, 'f2', 'clearance', 'HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/23', standing: false });
  factIs(rqd.world, 'f3', 'clearance', 'RELEASED', { standing: false });   // the owner's own REL is kept
  const asked = openTo(rqd.world, 'AP').map(r => ({ subjectId: r.subjectId, fact: r.fact, from: r.from, kind: r.transition.kind }));
  assert.deepStrictEqual(asked.sort((a, b) => a.subjectId.localeCompare(b.subjectId)), [
    { subjectId: 'f1', fact: 'clearance', from: 'system', kind: 'released' },
    { subjectId: 'f2', fact: 'clearance', from: 'system', kind: 'released' }]);
  assert.deepStrictEqual(rqd.item.cause, { subjectId: 'LTAG/23', fact: 'releaseSwitch', kind: 'set' });
});

test('H189 twin of S12: back to AUTO releases the switch\'s holds standing; their requests void (4-3-4 a; Q3)', () => {
  const ctx = engineCtx();
  const w0 = withSwitch(engineWorld({ f1: { surface: HS23, clearance: ['CLEARED'] },
    f2: { clearance: ['HOLD_FOR_RELEASE', { release: 'HFR' }] } }), 'LTAG/23');
  const rqd = ok(w0, ['AP'], 'LTAG/23', 'HFR', ctx);
  const req = onlyOpen(rqd.world);
  for (const [name, back] of [['typed AUTO', (w) => ok(w, ['AP'], 'LTAG/23', 'X HFR', ctx)],
    ['the world\'s revert (H189)', (w) => step(w, event('LTAG/23', 'releaseSwitch', 'revert'), ctx)]]) {
    const auto = back(rqd.world);
    factIs(auto.world, 'f1', 'clearance', 'RELEASED', { standing: true });
    factIs(auto.world, 'f2', 'clearance', 'HOLD_FOR_RELEASE', { release: 'HFR' });   // an untowered hold is not the switch's
    assert.equal(auto.world.requests[req.id].state, 'VOID', name);
  }
});

test('Q2: the standing release is marked; an owner\'s REL is not (4-3-4 a; H202)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { surface: ['TAXIING', { taxiRoute: ['A'], holdShort: ['LTAG/23'] }], clearance: ['CLEARED'] } });
  const hs = ok(w0, ['GC'], 'f1', 'HS 23', ctx);
  factIs(hs.world, 'f1', 'clearance', 'RELEASED', { standing: true, release: 'REL', runwayEnd: 'LTAG/23' });
  const t = { lookups: engineCtx().lookups, now: 0, world: withFlight({}).world, subjectId: 'F1', source: 'controller' };
  const cleared = { state: 'CLEARED', values: clearance.initial().values };
  assert.equal(clearance.transitions.released(cleared, { standing: true }, t).refusal, 'BAD_ARGS', 'a controller states no standing release');
  assert.equal(clearance.transitions.released(cleared, {}, t).values.standing, false);
  assert.equal(clearance.persist.check({ state: 'CLEARED', values: { ...cleared.values, standing: true } }), 'standing release in CLEARED');
});

test('R1 I1: a runway change after a standing release waits on the new end\'s switch (4-3-4 b; H202)', () => {
  // LTAG/05 AUTO, LTAG/23 REQUIRED (one switch per end, DES §6.2); f1 CLEARED, taxiing to 05, held by LC
  const ctx = engineCtx();
  const w0 = engineWorld({ switches: { 'LTAG/23': 'REQUIRED' }, f1: { surface: ['TAXIING', { taxiRoute: ['A'], holdShort: ['LTAG/05'] }],
    clearance: ['CLEARED', { route: ['KEMER'] }], control: ['HELD', { holder: 'LC' }] } });
  const hs05 = ok(w0, ['LC'], 'f1', 'HS 05', ctx);
  factIs(hs05.world, 'f1', 'clearance', 'RELEASED', { standing: true, runwayEnd: 'LTAG/05' });
  // the probe: CTO off REQUIRED 23 on 05's standing release (the backstop in runway-checks.js)
  no(hs05.world, ['LC'], 'f1', 'TO 23', ctx, 'NOT_RELEASED');
  ok(hs05.world, ['LC'], 'f1', 'TO 05', ctx);
  // lining up on 23 (or, after a re-taxi, holding short of it) takes the standing release back and asks 23's owner
  const retaxi = ok(hs05.world, ['GC', 'LC'], 'f1', 'T B 23', ctx);
  factIs(retaxi.world, 'f1', 'clearance', 'RELEASED', { standing: true, runwayEnd: 'LTAG/05' });
  for (const [from, text] of [[hs05.world, 'W 23'], [retaxi.world, 'HS 23'], [retaxi.world, 'W 23']]) {
    const moved = ok(from, ['LC'], 'f1', text, ctx);
    factIs(moved.world, 'f1', 'clearance', 'HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/23', standing: false });
    assert.deepStrictEqual(openTo(moved.world, 'AP').map(r => [r.subjectId, r.fact, r.from]), [['f1', 'clearance', 'system']], text);
    no(moved.world, ['LC'], 'f1', 'TO 23', ctx, 'NOT_RELEASED');
  }
  // at an AUTO end the standing release follows the flight: standing again, for that end
  const both = withSwitch(w0, 'LTAG/23', 'AUTO');
  const hs = ok(both, ['LC'], 'f1', 'HS 05', ctx);
  const lu = ok(hs.world, ['LC'], 'f1', 'W 23', ctx);
  factIs(lu.world, 'f1', 'clearance', 'RELEASED', { standing: true, runwayEnd: 'LTAG/23' });
  ok(lu.world, ['LC'], 'f1', 'TO 23', ctx);
});

// A flight cleared for the ILS 05 at LTAG, `nm` miles from its threshold, the FAF `faf` miles out (null: unknown).
const onFinal = (nm, faf) => ({
  ...withFlight({ lateral: { state: 'APPROACH_CLEARED', values: { approach: { type: 'ILS', runwayEnd: 'LTAG/05' } } } }),
  lookups: twoFieldLookups({ track: () => ({ airborne: true, finalNm: (e) => (e === 'LTAG/05' ? nm : null),
    fafNm: (e) => (e === 'LTAG/05' ? faf : null) }) }),
});
const holding = { ...withFlight({ lateral: { state: 'HOLDING', values: {} } }), lookups: twoFieldLookups() };
const KT = (kt) => ['ASSIGNED', { kt, mach: null, mod: null }];

test('S10: speed inside the FAF or 5 NM, whichever is closer, and in holding (5-7-1 c 3, c 4; Q7)', (t) => factTable(t, speed, [
  ['5-7-1 c 4 (FAF outside 5 NM: 5 NM binds)', ['NONE', {}], 'assign', { kt: 180 }, KT(180), onFinal(6, 7)],
  ['5-7-1 c 4 (FAF closer, not yet inside it)', ['NONE', {}], 'assign', { kt: 180 }, KT(180), onFinal(4.5, 4)],
  ['5-7-1 c 4 (inside the FAF)', ['NONE', {}], 'assign', { kt: 180 }, 'SPEED_INSIDE_5NM', onFinal(3.9, 4)],
  ['5-7-1 c 4 (at the FAF)', ['NONE', {}], 'assign', { kt: 180 }, 'SPEED_INSIDE_5NM', onFinal(4, 4)],
  ['5-7-1 c 4 (FAF unknown: 5 NM)', ['NONE', {}], 'assign', { kt: 180 }, 'SPEED_INSIDE_5NM', onFinal(4.5, null)],
  ['5-7-1 c 3 (in a holding pattern)', ['NONE', {}], 'assign', { kt: 210 }, 'SPEED_IN_HOLDING', holding],
  ['5-7-4 (resume is no assignment)', KT(210), 'resume', {}, ['NONE', {}], holding],
]));

test('S9: attest lists every approval the entry needs (5-4-5 b, 5-4-7 a 2; Q6)', () => {
  const ctx = engineCtx();
  const LC_AP = { from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'AIRBORNE', frequency: 'contact', release: true };
  const po = { id: 'rel9', kind: 'pointOut', state: 'APPROVED', version: 0, values: { restrictions: null, reason: null },
    parties: [{ role: 'flight', flightId: 'f1' }, { role: 'transferring', positionId: 'LC' }, { role: 'receiver', positionId: 'PAR' }] };
  const w0 = engineWorld({ f1: { control: agreed('LC', { position: 'AP' }, LC_AP), surface: ['AIRBORNE'] }, relations: [po] });
  no(w0, ['LC'], 'f1', '120', ctx, 'RECEIVER_APPROVAL_NEEDED', { candidates: ['AP', 'PAR'] });
  no(w0, ['LC'], 'f1', '120 CW AP', ctx, 'RECEIVER_APPROVAL_NEEDED', { by: 'PAR' });
  ok(w0, ['LC', 'AP', 'PAR'], 'f1', '120', ctx);   // one controller holds them all (H289)
  const both = ok(w0, ['LC'], 'f1', '120 cw ap par', ctx);
  factIs(both.world, 'f1', 'vertical', 'ASSIGNED', { alt: 120 });
  ok(w0, ['LC'], 'f1', '120 CW AP PAR GC', ctx);   // a statement of coordination that was not needed does no harm
  // only a trailing group of known Positions is an attestation (supervisor ruling); else the kind sees every word
  no(w0, ['LC'], 'f1', '120 CW AP XX', ctx, 'BAD_ARGS');
  no(w0, ['LC'], 'f1', '120 CW', ctx, 'BAD_ARGS');
  const fl250 = ok(w0, ['LC'], 'f1', '250 CW AP PAR', ctx);
  factIs(fl250.world, 'f1', 'vertical', 'ASSIGNED', { alt: 250 });
  assert.deepStrictEqual(typed(w0, ['LC'], 'f1', '250 CW AP PAR', ctx).attest, ['AP', 'PAR']);
  assert.deepStrictEqual(parseEntry('CO RWY HDG CW TO 090', { ...ctx, world: w0, subjectId: 'f1', hat: 'LC' }),
    { fact: 'lateral', kind: 'climbOut', args: { text: 'RWY HDG CW TO 090' } }, 'a remark holding CW stays text');
  const parsed = parseEntry('S250 CW AP', { ...ctx, world: w0, subjectId: 'f1', hat: 'LC' });
  assert.deepStrictEqual(parsed, { fact: 'speed', kind: 'assign', args: { kt: 250, mod: null }, attest: ['AP'] });
  const bare = apply(w0, { source: 'controller', hat: 'LC', sessionHats: ['LC'], subjectId: 'f1', fact: 'vertical', kind: 'maintain',
    args: { alt: 120 }, basedOnVersion: 0, attest: 'AP' }, ctx);
  assert.equal(bare.refusal, 'BAD_ARGS', 'attest is a list');
});

test('S8: a split leaves the element with plan NONE (2-1-13)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], plan: ['ACTIVE', { planRef: 'dd1801/7' }] },
    f2: { control: ['HELD', { holder: 'AP' }] } });
  const join = ok(w0, ['AP'], 'f1', 'FORM CSF2', ctx);
  const split = ok(join.world, ['AP'], 'f1', 'X FORM CSF2', ctx);
  const [made] = Object.values(split.world.flights).filter(f => !['f1', 'f2', 'f3'].includes(f.id));
  factIs(split.world, 'f1', 'plan', 'ACTIVE', { planRef: 'dd1801/7' });
  factIs(split.world, made.id, 'plan', 'NONE', { planRef: null, arrivalAt: null });
  assert.equal(made.facts.plan.version, 0);
});

test('S8: the element leaves with its own code, and its callsign stays live while it flies joined (2-1-13 a, b; local)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'], clearance: ['CLEARED', { route: ['KEMER'], code: '4321' }] },
    f2: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const join = ok(w0, ['AP'], 'f1', 'FORM CSF2', ctx);
  // the joined member's callsign is the formation's: no second record takes it (probe zz-probe-r1-d)
  const create = { source: 'controller', hat: 'CD', sessionHats: ['CD'], create: { callsign: 'csf2', rules: 'IFR', airborne: true } };
  const taken = apply(deepFreeze(join.world), deepFreeze(create), ctx);
  assert.deepStrictEqual([taken.refusal, taken.heldBy, taken.detail, taken.subjectId], ['CALLSIGN_IN_USE', 'f1', 'CSF2', undefined]);
  // 2-1-13 b: the element squawks its own code; only the lead keeps the formation's (2-1-13 a)
  const split = ok(join.world, ['AP'], 'f1', 'X FORM CSF2', ctx);
  const active = Object.values(split.world.flights).filter(f => f.life.state === 'ACTIVE');
  assert.deepStrictEqual(active.map(f => f.callsign).sort(), ['CSF1', 'CSF2', 'CSF3']);
  const [made] = active.filter(f => f.callsign === 'CSF2');
  assert.deepStrictEqual([made.facts.clearance.state, made.facts.clearance.values.code, made.beacon], ['CLEARED', null, '4002']);
  factIs(split.world, 'f1', 'clearance', 'CLEARED', { code: '4321' });
  // a world that has the callsign live elsewhere (an old file) refuses the split rather than make a second one
  const dup = structuredClone(join.world);
  dup.flights.f3.callsign = 'CSF2';
  no(dup, ['AP'], 'f1', 'X FORM CSF2', ctx, 'CALLSIGN_IN_USE', { heldBy: 'f3' });
});

test('R3a M5: a split element whose beacon another ACTIVE flight holds now starts with no code (2-1-13 b; ADR 0175 §7)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'], clearance: ['CLEARED', { route: ['KEMER'], code: '4321' }] },
    f2: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const join = ok(w0, ['AP'], 'f1', 'FORM CSF2', ctx);
  // the join released CSF2's beacon 4002; on a long joined leg the allocator gave it to CSF3 (store/codes.js)
  const taken = structuredClone(join.world);
  taken.flights.f3.facts.clearance = { state: 'CLEARED', values: { ...taken.flights.f3.facts.clearance.values, code: '4002' }, version: 1 };
  const split = ok(taken, ['AP'], 'f1', 'X FORM CSF2', ctx);
  const [made] = Object.values(split.world.flights).filter(f => f.life.state === 'ACTIVE' && f.callsign === 'CSF2');
  assert.deepStrictEqual([made.beacon, made.facts.clearance.values.code], [null, null], 'the controller assigns one (2-1-13 b)');
  // a beacon nobody holds is kept (the S8 row above), and a shared code is nobody's (world-reads.js codeHeldBy)
  const kept = ok(taken, ['AP'], 'f1', 'X FORM CSF2', engineCtx({ isSharedCode: (c) => c === '4002' }));
  assert.equal(Object.values(kept.world.flights).find(f => f.life.state === 'ACTIVE' && f.callsign === 'CSF2').beacon, '4002');
});

test('a join closes a member\'s ACTIVE plan in the same item; the lead\'s stays (2-1-13 a; local, DES §5.1)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], plan: ['ACTIVE', { planRef: 'dd1801/1' }] },
    f2: { control: ['HELD', { holder: 'AP' }], plan: ['ACTIVE', { planRef: 'dd1801/2' }] } });
  const join = ok(w0, ['AP'], 'f1', 'FORM CSF2', ctx);
  factIs(join.world, 'f2', 'plan', 'CLOSED', { planRef: 'dd1801/2' });
  factIs(join.world, 'f1', 'plan', 'ACTIVE', { planRef: 'dd1801/1' });
  assert.equal(join.world.flights.f2.life.reason, 'JOINED');
});

test('CHOOSE is answerable: a leading @field picks the field (Q5; Q4 rule 3)', () => {
  const both = (id) => (id === 'PAR_TWR' ? ['LTAG', 'LTAN'] : ['LTAG']);
  const ctx = twoFieldCtx({ fieldsOf: both });
  const w0 = engineWorld({ f2: { surface: HS23 } });
  no(w0, ['PAR_TWR'], 'f1', 'T A B', ctx, 'CHOOSE', { candidates: ['@LTAG', '@LTAN'] });
  const tx = ok(w0, ['PAR_TWR'], 'f1', 'T @LTAN A B', ctx);
  factIs(tx.world, 'f1', 'surface', 'TAXIING', { taxiRoute: ['A', 'B'] });
  assert.deepStrictEqual(typed(w0, ['PAR_TWR'], 'f1', 'T @LTAN A B', ctx).args, { route: ['A', 'B'], holdShort: [], field: 'LTAN' });
  no(w0, ['PAR_TWR'], 'f1', 'T @LTAG A', ctx, 'NOT_WRITER', { by: 'GC' });
  no(w0, ['PAR_TWR'], 'f1', 'T @LTBS A', ctx, 'BAD_ARGS');                  // not a field of the hat
  no(w0, ['PAR_TWR'], 'f2', 'T @LTAN A', ctx, 'BAD_ARGS');                  // rule 3: it is on LTAG
  // the other kinds that take the field: pattern, the one-word surface kinds, follow
  for (const [text, args] of [['DOWNWIND @LTAN', { leg: 'DOWNWIND', field: 'LTAN' }], ['GA @LTAN', { field: 'LTAN' }],
    ['#2 @LTAN', { seq: 2, field: 'LTAN' }], ['PRK @LTAN', { field: 'LTAN' }], ['FLW @LTAN CSF3', { traffic: 'f3', field: 'LTAN' }]]) {
    assert.deepStrictEqual(typed(w0, ['PAR_TWR'], 'f1', text, ctx).args, args, text);
  }
  no(w0, ['PAR_TWR'], 'f1', 'GA', ctx, 'CHOOSE', { candidates: ['@LTAG', '@LTAN'] });
  // a runway token is answered with the whole id, not a field word
  no(w0, ['PAR_TWR'], 'f1', 'LD 05', ctx, 'CHOOSE', { candidates: ['LTAG/05', 'LTAN/05'] });
});

test('relations end by typed word (DES §5.5; 7-2-1, 3-8-1, 9-3-1; Q8)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'LC' }], surface: ['AIRBORNE'] }, f2: { surface: ['AIRBORNE'] },
    f3: { surface: ['AIRBORNE'] } });
  // visual separation
  const vs = ok(w0, ['LC'], 'f1', 'VS CSF2 T', ctx);
  const vsEnd = ok(vs.world, ['LC'], 'f1', 'X VS', ctx);
  assert.deepStrictEqual(Object.values(vsEnd.world.relations).map(r => [r.kind, r.state]), [['visualSep', 'ENDED']]);
  const vs2 = ok(vs.world, ['LC'], 'f1', 'VS CSF3 P', ctx);
  no(vs2.world, ['LC'], 'f1', 'X VS', ctx, 'CHOOSE');
  const picked = ok(vs2.world, ['LC'], 'f1', 'X VS CSF3', ctx);
  assert.deepStrictEqual(Object.values(picked.world.relations).map(r => r.state).sort(), ['APPLIED', 'ENDED']);
  no(w0, ['LC'], 'f1', 'X VS', ctx, 'UNKNOWN_SUBJECT');
  // follow
  const flw = ok(w0, ['LC'], 'f1', 'FLW CSF2', ctx);
  const flwEnd = ok(flw.world, ['LC'], 'f1', 'X FLW', ctx);
  assert.deepStrictEqual(Object.values(flwEnd.world.relations).map(r => [r.kind, r.state]), [['follow', 'ENDED']]);
  // participation: the reason is typed
  const part = ok(w0, ['LC'], 'f1', 'PART R-7201 PR', ctx);
  no(part.world, ['LC'], 'f1', 'X PART R-7201', ctx, 'BAD_ARGS');
  const left = ok(part.world, ['LC'], 'f1', 'X PART R-7201 LEFT', ctx);
  assert.deepStrictEqual(Object.values(left.world.relations).map(r => [r.state, r.values.reason]), [['ENDED', 'LEFT']]);
  const rcl = ok(part.world, ['LC'], 'f1', 'X PART R-7201 RCL', ctx);
  assert.deepStrictEqual(Object.values(rcl.world.relations).map(r => r.values.reason), ['RECALLED']);
});

test('follow ends when either flight lands (3-8-1)', () => {
  const ctx = engineCtx();
  const follow = { id: 'rel9', kind: 'follow', state: 'ISSUED', version: 0, values: {},
    parties: [{ role: 'follower', flightId: 'f1' }, { role: 'traffic', flightId: 'f2' }] };
  const landing = ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }];
  for (const who of ['f1', 'f2']) {
    const w0 = engineWorld({ [who]: { surface: landing }, relations: [follow] });
    const landed = step(w0, event(who, 'surface', 'landed'), ctx);
    assert.equal(landed.world.relations.rel9.state, 'ENDED', who);
  }
  assert.match(ROWS.find(r => r.id === '32').cite, /3-8-1/);
});

test('LUAW from a full-length point the tower cannot see is refused (3-9-4)', () => {
  const blind = (e) => ({ nightIntersections: [], notVisible: [], departurePointVisible: e !== 'LTAG/23' });
  const ctx = engineCtx({ luawRules: blind });
  const w0 = engineWorld({ f1: { surface: HS23 } });
  no(w0, ['LC'], 'f1', 'W 23', ctx, 'LUAW_NOT_VISIBLE');
  ok(w0, ['LC'], 'f1', 'W 23 @B', ctx);                 // an intersection the tower sees (notVisible names none)
  ok(engineWorld({ f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } }), ['LC'], 'f1', 'W 05', ctx);
});

test('place facts are typed: release switch and runway status (4-3-4, H202; local; Q9)', () => {
  assert.deepStrictEqual(tokensFor('releaseSwitch'), ['^HFR$', '^X HFR$']);
  assert.deepStrictEqual(tokensFor('runwayStatus'), ['^OPEN$', '^CLSD$', '^WORKS$', '^INSP$']);
  const ctx = engineCtx();
  const w0 = structuredClone(engineWorld());
  w0.places['LTAG/05-23'] = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['runwayStatus'] });
  const closed = ok(w0, ['LC'], 'LTAG/05-23', 'CLSD', ctx);
  assert.equal(closed.world.places['LTAG/05-23'].facts.runwayStatus.state, 'CLOSED');
  no(w0, ['GC'], 'LTAG/05-23', 'WORKS', ctx, 'NOT_WRITER', { by: 'LC' });
  const works = ok(w0, ['LC'], 'LTAG/05-23', 'WORKS', ctx);
  no(works.world, ['LC'], 'LTAG/05-23', 'OPEN', ctx, 'BAD_TRANSITION');   // rule 2: an inspection first
  const insp = ok(works.world, ['LC'], 'LTAG/05-23', 'INSP', ctx);
  ok(insp.world, ['LC'], 'LTAG/05-23', 'OPEN', ctx);
  no(withSwitch(w0, 'LTAG/23'), ['LC'], 'LTAG/23', 'HFR', ctx, 'NOT_WRITER', { by: 'AP' });
  no(withSwitch(w0, 'LTAG/23'), ['AP'], 'LTAG/23', 'HFR NOW', ctx, 'BAD_ARGS');
});
