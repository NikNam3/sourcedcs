// The flight engine, apply (STATE-MODEL-PLAN-S1 Task 14; docs/wip/DES-STATE-MODEL.md §5.1, §5.3, §5.4, §7, §11; H205,
// H211, H214; carry.md M1, M15; questions.md Q2, Q28). Review Focus 1 (`stale after an effect`) and 2 (`event on an
// ended flight`) are here; the requests (Q12, M2, voiding, recheck) are in flight-engine-requests.test.mjs and undo in
// flight-undo.test.mjs. Every world and input handed to the engine is deep-frozen (helpers/flight-engine-world.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx, entry, relEntry, event, answer, step, refused, undoStep, onlyOpen, refsOf, factIs } from './helpers/flight-engine-world.mjs';
import { INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { effectsWith } = require('../src/flight/effects/index.js');
const { row, factChange, input } = require('../src/flight/effects/kit.js');

const route = (from, to, when) => INCIRLIK_ROUTES.find(r => r.from === from && r.to === to && r.when === when);

test('FC on GC opens the request; the LC grant agrees, sends and moves control at once (H205, H214, DES §6.4)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'GC' }], surface: ['TAXIING', { taxiRoute: ['A'], holdShort: [] }] } });
  const fc = step(w0, entry(w0, 'GC', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  // H214: the entry is only the offer, the frequency does not change
  const req = onlyOpen(fc.world);
  assert.deepStrictEqual(refsOf(fc.item), [`request ${req.id}`]);
  assert.deepStrictEqual(fc.world.flights.f1.facts.frequency, w0.flights.f1.facts.frequency);
  assert.deepStrictEqual(fc.world.flights.f1.facts.control, w0.flights.f1.facts.control);
  assert.deepStrictEqual({ from: req.from, to: req.to, fact: req.fact, basedOnVersion: req.basedOnVersion, transition: req.transition },
    { from: 'GC', to: 'LC', fact: 'control', basedOnVersion: 0, transition: { kind: 'agree', args: { receiving: { position: 'LC' },
      route: route('GC', 'LC'), trigger: null, released: true, frequency: { mode: 'CONTACT', at: null } } } });
  assert.deepStrictEqual(fc.item.cause, { subjectId: 'f1', fact: 'frequency', kind: 'send' });
  assert.equal(fc.item.source, 'controller');
  assert.equal(fc.item.hat, 'GC');

  const gr = step(fc.world, answer('LC', req.id), ctx);
  factIs(gr.world, 'f1', 'control', 'HELD', { holder: 'LC' });
  factIs(gr.world, 'f1', 'frequency', 'SENT', { position: 'LC', mode: 'CONTACT' });
  assert.equal(gr.world.requests[req.id].state, 'GRANTED');
  // one item: the request, control (agree and move folded into one change) and the frequency (row 26)
  assert.deepStrictEqual(refsOf(gr.item).sort(), ['fact f1 control', 'fact f1 frequency', `request ${req.id}`]);
  const control = gr.item.changes.find(c => c.ref.fact === 'control');
  assert.deepStrictEqual(control.from, fc.world.flights.f1.facts.control, 'whole before snapshot');
  assert.deepStrictEqual(control.to, gr.world.flights.f1.facts.control, 'whole after snapshot');
  assert.equal(control.to.version, 2);
  assert.deepStrictEqual(gr.item.cause, { subjectId: 'f1', answer: 'grant', request: req.id, fact: 'control', kind: 'agree' });
  assert.equal(gr.item.hat, 'LC');
});

test('AP FC LC: the LC grant agrees and sends; control moves at CHECK_IN after CI (2-1-15 a 2, H199, H205)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const fc = step(w0, entry(w0, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const req = onlyOpen(fc.world);
  assert.equal(req.transition.args.trigger, 'CHECK_IN');
  const gr = step(fc.world, answer('LC', req.id), ctx);
  factIs(gr.world, 'f1', 'control', 'TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' }, trigger: 'CHECK_IN' });
  factIs(gr.world, 'f1', 'frequency', 'SENT', { position: 'LC' });
  const ci = step(gr.world, entry(gr.world, 'LC', 'f1', 'frequency', 'confirm'), ctx);
  factIs(ci.world, 'f1', 'frequency', 'ON_FREQUENCY', { position: 'LC' });
  factIs(ci.world, 'f1', 'control', 'HELD', { holder: 'LC', movedVia: route('AP', 'LC') });
  assert.deepStrictEqual(refsOf(ci.item).sort(), ['fact f1 control', 'fact f1 frequency']);
});

test('H214: the receiver\'s UN changes only the request', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const fc = step(w0, entry(w0, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const req = onlyOpen(fc.world);
  const un = step(fc.world, answer('LC', req.id, 'unable'), ctx);
  assert.deepStrictEqual(refsOf(un.item), [`request ${req.id}`]);
  assert.equal(un.world.requests[req.id].state, 'REFUSED');
  assert.deepStrictEqual(un.world.flights, fc.world.flights);
});

test('M15: a restricted accept agrees control only; the holder\'s later FC is the plain send (4-7-4, Q19)', () => {
  let track = null;
  const ctx = engineCtx({ track: () => track });
  const w0 = engineWorld({ military: ['f1'], f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const fc = step(w0, entry(w0, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const req = onlyOpen(fc.world);
  track = { airborne: true, altFt: 1500, aglFt: 1000, turning: false };
  const gr = step(fc.world, answer('LC', req.id), ctx);
  factIs(gr.world, 'f1', 'control', 'TRANSFER_AGREED', { receiving: { position: 'LC' } });
  assert.deepStrictEqual(gr.world.flights.f1.facts.frequency, w0.flights.f1.facts.frequency);
  // still restricted: the holder's FC is refused by the frequency fact itself
  refused(gr.world, entry(gr.world, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx, 'FREQ_CHANGE_RESTRICTED');
  track = { airborne: true, altFt: 6000, aglFt: 5500, turning: false };
  const later = step(gr.world, entry(gr.world, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  factIs(later.world, 'f1', 'frequency', 'SENT', { position: 'LC' });
  assert.deepStrictEqual(refsOf(later.item), ['fact f1 frequency'], 'no new request');
});

test('4-7-4, M15: a restricted FC along a route is the offer alone; its accept agrees control, the frequency waits', () => {
  const track = { airborne: true, altFt: 1500, aglFt: 1000, turning: true };
  const ctx = engineCtx({ track: () => track });
  const w0 = engineWorld({ military: ['f1'], f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const fc = step(w0, entry(w0, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const req = onlyOpen(fc.world);
  assert.equal(req.transition.args.frequency.mode, 'CONTACT');
  assert.deepStrictEqual(fc.world.flights.f1.facts.frequency, w0.flights.f1.facts.frequency, 'no frequency change yet');
  const gr = step(fc.world, answer('LC', req.id), ctx);
  factIs(gr.world, 'f1', 'control', 'TRANSFER_AGREED', { receiving: { position: 'LC' } });
  assert.deepStrictEqual(gr.world.flights.f1.facts.frequency, w0.flights.f1.facts.frequency);
});

test('4-7-4: a restricted send that is no offer (control agreed, or an outside frequency) is refused', () => {
  const track = { airborne: true, altFt: 1500, aglFt: 1000, turning: false };
  const ctx = engineCtx({ track: () => track });
  const w0 = engineWorld({ military: ['f1'], f1: { control: ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' } }], surface: ['AIRBORNE'] } });
  refused(w0, entry(w0, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx, 'FREQ_CHANGE_RESTRICTED');
  const stays = step(w0, entry(w0, 'AP', 'f1', 'frequency', 'send', { position: 'LC', mode: 'STAYS' }), ctx);
  factIs(stays.world, 'f1', 'frequency', 'ON_FREQUENCY', { position: 'LC', mode: 'STAYS' });
});

test('self-coordination: a request to another hat of the session is granted when opened, one item (DES §11, H196)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'GC' }] } });
  const fc = step(w0, entry(w0, ['GC', 'LC'], 'f1', 'frequency', 'send', { position: 'LC', mode: 'CONTACT' }), ctx);
  const [req] = Object.values(fc.world.requests);
  assert.equal(req.state, 'GRANTED');
  factIs(fc.world, 'f1', 'control', 'HELD', { holder: 'LC' });
  factIs(fc.world, 'f1', 'frequency', 'SENT', { position: 'LC' });
  const reqChange = fc.item.changes.find(c => c.ref.type === 'request');
  assert.equal(reqChange.from, null);
  assert.equal(reqChange.to.state, 'GRANTED');
  assert.equal(fc.item.hat, 'GC');
});

test('self-coordination: control moves at once, without the check-in; another trigger still waits (H199 "combined Positions move at once")', () => {
  const ctx = engineCtx();
  const send = (w, hats, position) => step(w, entry(w, hats, 'f1', 'frequency', 'send', { position, mode: 'CONTACT' }), ctx);
  const arrival = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }], surface: ['AIRBORNE'] } });
  const own = send(arrival, ['AP', 'LC'], 'LC');
  factIs(own.world, 'f1', 'control', 'HELD', { holder: 'LC' });
  factIs(own.world, 'f1', 'frequency', 'SENT', { position: 'LC' });
  const undone = undoStep(own.world, own.item, 'AP', ctx);
  factIs(undone.world, 'f1', 'control', 'HELD', { holder: 'AP' });
  const asked = send(arrival, 'AP', 'LC');
  factIs(step(asked.world, answer('LC', onlyOpen(asked.world).id), ctx).world, 'f1', 'control', 'TRANSFER_AGREED', { holder: 'AP', trigger: 'CHECK_IN' });
  const departure = engineWorld({ f1: { control: ['HELD', { holder: 'LC' }], surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } });
  factIs(send(departure, ['LC', 'AP'], 'AP').world, 'f1', 'control', 'TRANSFER_AGREED', { holder: 'LC', trigger: 'AIRBORNE' });
});

test('self-coordination through the system: one session holding the tower and the release owner asks nobody (DES §11; ADR 0174 SELF)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ switches: { 'LTAG/05': 'REQUIRED' }, f1: { control: ['HELD', { holder: 'LC' }], surface: ['TAXIING', { taxiRoute: ['A'] }],
    clearance: ['CLEARED', { asFiled: true }], plan: ['ACTIVE'] } });
  // LC and AP in one session: row 12's release request (from the system, to AP) is granted in the HS item
  const hs = step(w0, entry(w0, ['LC', 'AP'], 'f1', 'surface', 'holdShort', { runwayEnd: 'LTAG/05' }), ctx);
  factIs(hs.world, 'f1', 'clearance', 'RELEASED', { release: 'REL' });
  const [req] = Object.values(hs.world.requests);
  assert.deepStrictEqual([req.from, req.to, req.state], ['system', 'AP', 'GRANTED']);
  assert.equal(hs.item.hat, 'LC');
  // LC alone: the request stays open to AP
  const alone = step(w0, entry(w0, 'LC', 'f1', 'surface', 'holdShort', { runwayEnd: 'LTAG/05' }), ctx);
  factIs(alone.world, 'f1', 'clearance', 'HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/05' });
  assert.equal(onlyOpen(alone.world).to, 'AP');
  // a world event's request: no session entered it, so AP is asked
  const ev = step(w0, event('f1', 'surface', 'holdShort', { runwayEnd: 'LTAG/05' }), ctx);
  factIs(ev.world, 'f1', 'clearance', 'HOLD_FOR_RELEASE');
  assert.equal(onlyOpen(ev.world).from, 'system');
});

test('stale after an effect (Review Focus 1, DES §5.1): LC typed against surface v3, the go-around made it v4', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'LC' }],
    surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP', restrictedLowApproach: false }, 3] } });
  const typed = entry(w0, 'LC', 'f1', 'surface', 'land', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' });
  assert.equal(typed.basedOnVersion, 3);
  // P/CG GO AROUND, effect row 23: the go-around takes the flight off the landing clearance
  const ga = step(w0, event('f1', 'pattern', 'goAround'), ctx);
  factIs(ga.world, 'f1', 'surface', 'AIRBORNE');
  assert.equal(ga.world.flights.f1.facts.surface.version, 4);
  assert.equal(ga.item.source, 'world');
  assert.equal(ga.item.hat, null);
  const stale = refused(ga.world, typed, ctx, 'STALE_FACT');
  assert.match(stale.detail, /surface/);
  // typed again against what it now sees, the entry applies
  const again = step(ga.world, entry(ga.world, 'LC', 'f1', 'surface', 'land', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }), ctx);
  factIs(again.world, 'f1', 'surface', 'CLEARED_TO_LAND');
});

test('event on an ended flight (Review Focus 2, DES §5.1 life): SUBJECT_ENDED, world unchanged, no item', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ ended: ['f2'], f2: { control: ['HELD', { holder: 'AP' }] },
    requests: [{ id: 'r9', subjectId: 'f2', fact: 'control', transition: { kind: 'agree', args: {} }, from: 'AP', to: 'LC',
      restrictions: null, state: 'OPEN', basedOnVersion: 0 }] });
  refused(w0, event('f2', 'frequency', 'lost', { cause: 'noContact' }), ctx, 'SUBJECT_ENDED');
  refused(w0, event('f2', 'surface', 'airborne'), ctx, 'SUBJECT_ENDED');
  refused(w0, entry(w0, 'AP', 'f2', 'vertical', 'maintain', { alt: 100 }), ctx, 'SUBJECT_ENDED');
  refused(w0, answer('LC', 'r9'), ctx, 'SUBJECT_ENDED');
  refused(w0, event('f9', 'surface', 'airborne'), ctx, 'UNKNOWN_SUBJECT');
});

test('split after join is not SUBJECT_ENDED (M1: only the input\'s subject is checked; DES §11, 2-1-13)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  const join = step(w0, relEntry(w0, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  const [formation] = Object.values(join.world.relations);
  assert.equal(formation.state, 'JOINED');
  assert.deepStrictEqual(join.world.flights.f2.life, { state: 'ENDED', reason: 'JOINED', lead: 'f1' });
  assert.deepStrictEqual(refsOf(join.item).sort(), ['life f2', `relation ${formation.id}`]);
  const split = step(join.world, relEntry(join.world, 'AP', 'f1', 'formation', 'split', { members: ['f2'] }, formation.id), ctx);
  assert.equal(split.world.relations[formation.id].state, 'SPLIT');
  const made = Object.values(split.world.flights).filter(f => !['f1', 'f2', 'f3'].includes(f.id));
  assert.equal(made.length, 1);
  assert.equal(made[0].callsign, 'CSF2');
  assert.equal(made[0].life.state, 'ACTIVE');
  factIs(split.world, made[0].id, 'control', 'HELD', { holder: 'AP' });
  const rec = split.item.changes.find(c => c.ref.type === 'record');
  assert.deepStrictEqual(rec, { ref: { type: 'record', subjectId: made[0].id }, from: null, to: made[0] });
});

// A throwaway row: a vector derives the next heading until `limit` (DES §5.3 depth guard).
const climbing = (limit) => effectsWith([row('L', 'local (test)', (c) => (
  factChange(c, 'lateral', ['heading']) && c.args.heading < limit ? [input(c.subjectId, 'lateral', 'heading', { heading: c.args.heading + 1 })] : []))]);

test('depth guard: effects four deep apply, a fifth is EFFECT_LOOP and nothing is applied (DES §5.3)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] } });
  const typed = entry(w0, 'AP', 'f1', 'lateral', 'heading', { heading: 90 });
  const four = step(w0, typed, ctx, { effectsOf: climbing(94) });
  factIs(four.world, 'f1', 'lateral', 'VECTORED', { heading: 94 });
  assert.equal(four.world.flights.f1.facts.lateral.version, 5);
  const loop = refused(w0, typed, ctx, 'EFFECT_LOOP', { effectsOf: climbing(95) });
  assert.match(loop.detail, /effect L/);
});

test('a derived input that refuses refuses the whole entry, naming the row (questions.md Q28)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] } });
  const bad = effectsWith([row('X', 'local (test)', (c) => (factChange(c, 'lateral', ['heading']) ? [input(c.subjectId, 'speed', 'clear')] : []))]);
  const got = refused(w0, entry(w0, 'AP', 'f1', 'lateral', 'heading', { heading: 90 }), ctx, 'BAD_TRANSITION', { effectsOf: bad });
  assert.match(got.detail, /^effect X: BAD_TRANSITION/);
});

test('steps 3 and 4: unknown fact and kind, authority and the runway check refuse before anything applies (DES §5.6, 3-9-4)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'LC' }], surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] },
    f2: { surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/23', landingType: 'FULL_STOP', restrictedLowApproach: false }] } });
  refused(w0, { ...entry(w0, 'LC', 'f1', 'surface', 'luaw', { runwayEnd: 'LTAG/05' }), fact: 'nope' }, ctx, 'UNKNOWN_FACT');
  refused(w0, entry(w0, 'LC', 'f1', 'surface', 'nope'), ctx, 'UNKNOWN_KIND');
  refused(w0, entry(w0, 'GC', 'f1', 'vertical', 'maintain', { alt: 50 }), ctx, 'NOT_WRITER');
  refused(w0, entry(w0, 'LC', 'f1', 'surface', 'luaw', { runwayEnd: 'LTAG/05' }), ctx, 'LUAW_CONFLICT');
  refused(w0, { ...entry(w0, 'LC', 'f1', 'vertical', 'maintain', { alt: 50 }), basedOnVersion: undefined }, ctx, 'STALE_FACT');
  // the transition's own refusal (step 5)
  refused(w0, entry(w0, 'LC', 'f1', 'vertical', 'maintain', { alt: 5000 }), ctx, 'BAD_ARGS');
});

test('a new id that names a record the world holds throws: nothing is overwritten (ctx.nextId must be unique)', () => {
  const ctx = engineCtx();
  const w0 = engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  const join = step(w0, relEntry(w0, 'AP', 'f1', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), ctx);
  const [formation] = Object.values(join.world.relations);
  const split = relEntry(join.world, 'AP', 'f1', 'formation', 'split', { members: ['f2'] }, formation.id);
  const clash = { ...ctx, nextId: (prefix) => `${prefix}3` };
  assert.throws(() => step(join.world, split, clash), /ctx.nextId\('f'\) answered f3/);
});
