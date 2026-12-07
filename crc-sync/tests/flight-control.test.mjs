// The control fact, the route pick and the control triggers (STATE-MODEL-PLAN-S1 Task 7; docs/wip/DES-STATE-MODEL.md
// §5.2 control, §6.4; H199, H205, H213; questions.md Q17, Q18). Every row quotes its paragraph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable, deepFreeze } from './helpers/flight-kit.mjs';
import { fixtureCtx, fixtureLookups, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';
import { grammarTable } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const control = require('../src/flight/facts/control.js');
const grammar = require('../src/flight/grammar/control.js');
const { pickRoute } = require('../src/flight/route-pick.js');
const { triggerMet } = require('../src/flight/control-triggers.js');
const { initialOf } = require('../src/flight/fact-kit.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');

const route = (from, to, when) => INCIRLIK_ROUTES.find(r => r.from === from && r.to === to && r.when === when);
const LSO_ROUTE = Object.freeze({ from: 'LC', outside: 'LSO', flow: 'inbound', controlAt: { atFix: 'TARSU' } });
const withLso = fixtureLookups({ routes: (from) => [...INCIRLIK_ROUTES.filter(r => r.from === from), LSO_ROUTE]
  .filter(r => r.from === from).map(r => structuredClone(r)) });
const twoPlain = fixtureLookups({ routes: (from) => (from === 'LC'
  ? [{ from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'AIRBORNE' }, { from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'CHECK_IN' }]
  : []) });

const C0 = { holder: null, receiving: null, route: null, trigger: null, restrictions: null, released: false, altAtAgree: null,
  movedVia: null, outside: null };
const HELD_LC = { ...C0, holder: 'LC' };
/** A world holding F1 with these facts (pattern for the implied `when`). */
function worldWith(facts = {}) {
  const world = emptyWorld();
  world.flights.F1 = { kind: 'flight', id: 'F1', aircraft: { military: false }, facts };
  return world;
}
const asLC = { hat: 'LC', subjectId: 'F1', world: worldWith() };

test('control: initial is HELD with a holder, NONE without one (H213; questions.md Q1, R12)', () => {
  assert.equal(control.initialNeeds, undefined);
  assert.deepEqual(initialOf(control, undefined), { state: 'NONE', values: C0 });
  assert.deepEqual(initialOf(control, { holder: 'CD' }), { state: 'HELD', values: { ...C0, holder: 'CD' } });
});

test('control: take and offer (H213, 5-4-5, H205)', (t) => {
  const AGREED = { ...HELD_LC, receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE' };
  factTable(t, control, [
    ['H213 (pickup)', ['NONE', C0], 'take', {}, ['HELD', { holder: 'GC', outside: null }], { hat: 'GC' }],
    ['H213', ['NONE', { ...C0, outside: 'LSO', movedVia: LSO_ROUTE }], 'take', {}, ['HELD', { holder: 'AP', outside: null, movedVia: null }],
      { hat: 'AP' }],
    ['H213', ['HELD', HELD_LC], 'take', {}, 'BAD_TRANSITION', { hat: 'GC' }],
    ['H213', ['NONE', C0], 'take', {}, 'BAD_ARGS', { hat: null }],
    ['5-4-5, H205', ['HELD', HELD_LC], 'offer', { to: 'AP' }, ['HELD', HELD_LC], asLC],
    ['5-4-5, H205', ['HELD', HELD_LC], 'offer', { to: 'GC' }, ['HELD', HELD_LC], asLC],
    ['5-4-5, H205; DES §6.4 (HO AP @TARSU)', ['HELD', HELD_LC], 'offer', { to: 'AP', trigger: { atFix: 'TARSU' }, released: false },
      ['HELD', HELD_LC], asLC],
    ['DES §6.4 when; questions.md Q18', ['HELD', HELD_LC], 'offer', { to: 'AP', when: 'GO_AROUND' }, ['HELD', HELD_LC], asLC],
    ['H213; questions.md Q18', ['HELD', HELD_LC], 'offer', { to: 'LSO' }, ['HELD', HELD_LC], { ...asLC, lookups: withLso }],
    ['H212; questions.md Q18', ['HELD', HELD_LC], 'offer', { to: 'PAR' }, 'NO_ROUTE', asLC],
    ['DES §6.4 when; questions.md Q18', ['HELD', HELD_LC], 'offer', { to: 'AP', when: 'SFA' }, 'NO_ROUTE', asLC],
    ['DES §2 anti-goals (never a first match); questions.md Q18', ['HELD', HELD_LC], 'offer', { to: 'AP' }, 'CHOOSE',
      { ...asLC, lookups: twoPlain }],
    ['5-4-5', ['HELD', HELD_LC], 'offer', { to: 'XYZ' }, 'UNKNOWN_POSITION', asLC],
    ['5-4-5', ['HELD', HELD_LC], 'offer', { to: 'LC' }, 'BAD_ARGS', asLC],
    ['5-4-5', ['HELD', HELD_LC], 'offer', { to: 'AP', trigger: 'SOMETIME' }, 'BAD_ARGS', asLC],
    ['5-4-5', ['HELD', HELD_LC], 'offer', { to: 'AP', released: 'yes' }, 'BAD_ARGS', asLC],
    ['5-4-5', ['NONE', C0], 'offer', { to: 'AP' }, 'BAD_TRANSITION', asLC],
    ['5-4-5', ['TRANSFER_AGREED', AGREED], 'offer', { to: 'AP' }, 'BAD_TRANSITION', asLC],
  ]);
});

test('control: agree and move (5-4-5, H205, 2-1-15 a 2, H213; questions.md Q17)', (t) => {
  const out = route('LC', 'AP');
  const track = (altFt) => ({ subjectId: 'F1', lookups: fixtureLookups({ track: () => ({ altFt }) }) });
  const AGREED = { ...HELD_LC, receiving: { position: 'AP' }, route: out, trigger: 'AIRBORNE', released: true, altAtAgree: 0 };
  const AGREED_OUT = { ...HELD_LC, receiving: { outside: 'LSO' }, route: LSO_ROUTE, trigger: { atFix: 'TARSU' } };
  factTable(t, control, [
    ['5-4-5, H205', ['HELD', HELD_LC], 'agree', { receiving: { position: 'AP' }, route: out, trigger: 'AIRBORNE' },
      ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' }, route: out, trigger: 'AIRBORNE', restrictions: null,
        released: false, altAtAgree: null }]],
    ['5-4-5 (restrictions with the accept), H205', ['HELD', HELD_LC], 'agree',
      { receiving: { position: 'AP' }, route: out, trigger: 'AIRBORNE', restrictions: 'MAINT 050', released: true, altFt: 5000 },
      ['TRANSFER_AGREED', { restrictions: 'MAINT 050', released: true, altAtAgree: 5000 }]],
    ['H199; questions.md Q17 (altitude at agreement from the track)', ['HELD', HELD_LC], 'agree',
      { receiving: { position: 'AP' }, route: out, trigger: { atAltFt: 10000 } }, ['TRANSFER_AGREED', { altAtAgree: 3000 }], track(3000)],
    ['DES §6.4 (no controlAt: moves at the accept); questions.md Q17', ['HELD', HELD_LC], 'agree',
      { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null }, ['TRANSFER_AGREED', { trigger: null }]],
    ['H213 (released outside CRC)', ['HELD', HELD_LC], 'agree', { receiving: { outside: 'LSO' }, route: LSO_ROUTE,
      trigger: { atFix: 'TARSU' } }, ['TRANSFER_AGREED', { receiving: { outside: 'LSO' } }]],
    ['5-4-5', ['HELD', HELD_LC], 'agree', { receiving: { position: 'XYZ' }, route: out, trigger: null }, 'UNKNOWN_POSITION'],
    ['5-4-5', ['HELD', HELD_LC], 'agree', { receiving: { position: 'AP', outside: 'LSO' }, route: out, trigger: null }, 'BAD_ARGS'],
    ['5-4-5', ['HELD', HELD_LC], 'agree', { receiving: { position: 'AP' }, trigger: null }, 'BAD_ARGS'],
    ['H199', ['HELD', HELD_LC], 'agree', { receiving: { position: 'AP' }, route: out, trigger: { atFix: 1 } }, 'BAD_ARGS'],
    ['5-4-5', ['NONE', C0], 'agree', { receiving: { position: 'AP' }, route: out, trigger: null }, 'BAD_TRANSITION'],
    ['5-4-5', ['TRANSFER_AGREED', AGREED], 'agree', { receiving: { position: 'AP' }, route: out, trigger: null }, 'BAD_TRANSITION'],
    ['2-1-15 a 2, H213', ['TRANSFER_AGREED', AGREED], 'move', {}, ['HELD', { ...C0, holder: 'AP', movedVia: out }]],
    ['H213 (control NONE, the agency named)', ['TRANSFER_AGREED', AGREED_OUT], 'move', {},
      ['NONE', { ...C0, outside: 'LSO', movedVia: LSO_ROUTE }]],
    ['2-1-15 a 2', ['HELD', HELD_LC], 'move', {}, 'BAD_TRANSITION'],
  ]);
  assert.deepEqual(control.writers.take, { by: 'anyPosition' });
  assert.deepEqual(control.writers.offer, { by: 'controlHolder' });
  assert.deepEqual(control.writers.agree, { by: 'world' });
  assert.deepEqual(control.writers.move, { by: 'world' });
  assert.match(control.persist.check({ state: 'HELD', values: { ...HELD_LC, trigger: 'SOON' } }), /trigger/);
  // DES §5.9 (final review 1 #6): a stored state that contradicts its values stops start-up.
  assert.match(control.persist.check({ state: 'HELD', values: C0 }), /without a holder/);
  assert.match(control.persist.check({ state: 'NONE', values: HELD_LC }), /NONE with a holder/);
  assert.match(control.persist.check({ state: 'TRANSFER_AGREED', values: HELD_LC }), /receiving/);
  assert.match(control.persist.check({ state: 'TRANSFER_AGREED', values: { ...HELD_LC, receiving: { position: 'AP', outside: 'LSO' } } }), /receiving/);
  assert.match(control.persist.check({ state: 'HELD', values: { ...HELD_LC, receiving: { position: 'AP' } } }), /HELD with a receiver/);
  assert.equal(control.persist.check({ state: 'TRANSFER_AGREED', values: { ...HELD_LC, receiving: { outside: 'LSO' } } }), null);
});

test('route pick (DES §6.4, H205, H212, H213; questions.md Q18)', () => {
  const ctx = (lookups = fixtureLookups()) => deepFreeze({ ...fixtureCtx(), lookups });
  const goAround = { facts: { pattern: { state: 'GO_AROUND', values: {}, version: 0 } } };
  const rows = [
    ['DES §6.4', { from: 'AP', to: 'LC' }, { route: route('AP', 'LC') }],
    ['DES §6.4 when', { from: 'AP', to: 'LC', when: 'SFA' }, { route: route('AP', 'LC', 'SFA') }],
    ['DES §6.4 when (implied by the pattern)', { from: 'LC', to: 'AP', flight: goAround }, { route: route('LC', 'AP', 'GO_AROUND') }],
    ['DES §6.4', { from: 'LC', to: 'AP' }, { route: route('LC', 'AP') }],
    ['DES §6.4 (go-around implied only towards a route that has it)', { from: 'LC', to: 'GC', flight: goAround },
      { route: route('LC', 'GC') }],
    ['H212', { from: 'LC', to: 'PAR' }, { refusal: 'NO_ROUTE' }],
    ['DES §6.4 when', { from: 'LC', to: 'AP', when: 'SFA' }, { refusal: 'NO_ROUTE' }],
    ['H213', { from: 'LC', to: 'LSO', lookups: withLso }, { route: LSO_ROUTE }],
    ['DES §2 anti-goals; mid review B9 (the receiver word: start-up must refuse such a file)',
      { from: 'LC', to: 'AP', lookups: twoPlain }, { refusal: 'CHOOSE', candidates: ['AP'] }],
    ['DES §6.4 when; ruling M7 (no plain route: choose the when, never pick it)', { from: 'X', to: 'Y',
      lookups: fixtureLookups({ routes: () => [{ from: 'X', to: 'Y', flow: 'inbound', when: 'SFA' }] }) },
      { refusal: 'CHOOSE', candidates: ['SFA'] }],
    ['DES §6.4 when; ruling M7 (the typed words)', { from: 'X', to: 'Y', lookups: fixtureLookups({ routes: () => [
      { from: 'X', to: 'Y', flow: 'inbound', when: 'SFA' }, { from: 'X', to: 'Y', flow: 'inbound', when: 'GO_AROUND' }] }) },
      { refusal: 'CHOOSE', candidates: ['SFA', 'GA'] }],
    ['DES §6.4 when; AIM 5-4-21, Q15 (a missed approach goes back like a go-around; mid review B7)',
      { from: 'LC', to: 'AP', flight: { facts: { lateral: { state: 'MISSED_APPROACH', values: {}, version: 0 } } } },
      { route: route('LC', 'AP', 'GO_AROUND') }],
  ];
  for (const [cite, { lookups, ...args }, want] of rows) {
    const got = pickRoute({ ...args, flight: args.flight ?? null }, ctx(lookups));
    if (want.refusal) for (const [k, x] of Object.entries(want)) assert.deepEqual(got[k], x, `${cite}: ${JSON.stringify(got)}`);
    else assert.deepEqual(got, want, cite);
  }
});

test('control: the grammar (DES §5.2 control; questions.md Q5, Q18)', (t) => {
  grammarTable(t, grammar, [
    ['5-4-5 (handoff)', 'HO AP', { kind: 'offer', args: { to: 'AP' } }],
    ['DES §5.2 control (HO AP @TARSU); H199', 'HO AP @TARSU', { kind: 'offer', args: { to: 'AP', trigger: { atFix: 'TARSU' } } }],
    ['DES §5.2 control (HO CTR NR)', 'ho ap nr', { kind: 'offer', args: { to: 'AP', released: false } }],
    ['H199; questions.md Q18', 'HO AP @120 NR GA',
      { kind: 'offer', args: { to: 'AP', trigger: { atAltFt: 12000 }, released: false, when: 'GO_AROUND' } }],
    ['5-4-5; questions.md Q18', 'HO LC SFA', { kind: 'offer', args: { to: 'LC', when: 'SFA' } }, { hat: 'AP' }],
    ['H213; questions.md Q18', 'HO LSO', { kind: 'offer', args: { to: 'LSO' } }, { lookups: withLso }],
    ['5-4-5; questions.md Q18', 'HO LSO', 'UNKNOWN_POSITION'],
    ['5-4-5', 'HO', 'BAD_ARGS'],
    ['5-4-5', 'HO AP NR NR', 'BAD_ARGS'],
    ['5-4-5', 'HO AP FOO', 'BAD_ARGS'],
    ['2-1-15 a 1; questions.md Q5', 'HO AP @NOWHERE', 'UNKNOWN_FIX'],
    ['local (pickup; H213)', 'PU', { kind: 'take', args: {} }],
    ['local', 'PU AP', 'BAD_ARGS'],
  ]);
  assert.equal(grammar.fact, 'control');
});

// triggerMet: F1, control TRANSFER_AGREED from LC to `receiving`, the given trigger, other facts as named.
function agreed(trigger, { receiving = { position: 'AP' }, routeOf = route('LC', 'AP'), altAtAgree = null, facts = {} } = {}) {
  return deepFreeze({ kind: 'flight', id: 'F1', aircraft: { military: false }, facts: {
    control: { state: 'TRANSFER_AGREED', version: 0, values: { ...HELD_LC, receiving, route: routeOf, trigger, altAtAgree } },
    ...Object.fromEntries(Object.entries(facts).map(([n, [state, values = {}]]) => [n, { state, values, version: 0 }])) } });
}
const lk = (over) => ({ lookups: fixtureLookups(over) });
const at = (track) => lk({ track: () => track });
const onFreq = (position, state = 'ON_FREQUENCY') => ({ frequency: [state, { position, outside: null, mode: 'CONTACT', at: null }] });

test('triggerMet: one met and one unmet row per trigger (2-1-15, H199; questions.md Q17)', () => {
  const sfa = route('AP', 'LC', 'SFA');
  const final = (n) => at({ finalNm: (end) => (end === 'LTAG/05' ? n : null) });
  const approach = { lateral: ['APPROACH_CLEARED', { approach: { runwayEnd: 'LTAG/05' } }] };
  const rows = [
    ['H199; DES §6.4 (no controlAt: at the accept)', agreed(null), {}, true],
    ['2-1-15 (nothing agreed, nothing moves)', { ...agreed(null), facts: { control: { state: 'HELD', values: HELD_LC, version: 0 } } }, {}, false],
    ['2-1-15 a 2; H205 (check-in)', agreed('CHECK_IN', { facts: onFreq('AP') }), {}, true],
    ['2-1-15 a 2', agreed('CHECK_IN', { facts: onFreq('AP', 'SENT') }), {}, false],
    ['2-1-15 a 2', agreed('CHECK_IN', { facts: onFreq('GC') }), {}, false],
    ['H199 (frequency stays: nothing to check in on)', agreed('CHECK_IN', { receiving: { position: 'LC' }, routeOf: sfa }), {}, true],
    ['H213 (an outside agency: sent is all we see)', agreed('CHECK_IN', { receiving: { outside: 'LSO' }, routeOf: LSO_ROUTE,
      facts: { frequency: ['SENT', { position: null, outside: 'LSO', mode: 'CONTACT', at: null }] } }), {}, true],
    ['H213', agreed('CHECK_IN', { receiving: { outside: 'LSO' }, routeOf: LSO_ROUTE, facts: onFreq('LC') }), {}, false],
    ['2-1-15 a 1; H199', agreed('IN_AIRSPACE'), lk({ inAirspace: (id, p) => id === 'F1' && p === 'AP' }), true],
    ['2-1-15 a 1; H199', agreed('IN_AIRSPACE'), {}, false],
    ['H199', agreed('AIRBORNE', { facts: { surface: ['AIRBORNE'] } }), {}, true],
    ['H199', agreed('AIRBORNE', { facts: { surface: ['CLEARED_FOR_TAKEOFF'] } }), {}, false],
    ['H199 (release granted)', agreed('RELEASE_GRANTED', { facts: { clearance: ['RELEASED'] } }), {}, true],
    ['H199', agreed('RELEASE_GRANTED', { facts: { clearance: ['HOLD_FOR_RELEASE'] } }), {}, false],
    ['2-1-15 a 1 (fix)', agreed({ atFix: 'TARSU' }), at({ passed: (fix) => fix === 'TARSU' }), true],
    ['2-1-15 a 1', agreed({ atFix: 'TARSU' }), at({ passed: () => false }), false],
    ['2-1-15 a 1; questions.md Q4 c (no track, never a guess)', agreed({ atFix: 'TARSU' }), {}, false],
    ['2-1-15 a 1 (altitude, climbing)', agreed({ atAltFt: 10000 }, { altAtAgree: 3000 }), at({ altFt: 11000 }), true],
    ['2-1-15 a 1', agreed({ atAltFt: 10000 }, { altAtAgree: 3000 }), at({ altFt: 9000 }), false],
    ['H199 (within 300 ft)', agreed({ atAltFt: 10000 }, { altAtAgree: 3000 }), at({ altFt: 9750 }), true],
    ['2-1-15 a 1 (altitude, descending)', agreed({ atAltFt: 10000 }, { altAtAgree: 15000 }), at({ altFt: 9000 }), true],
    ['2-1-15 a 1', agreed({ atAltFt: 10000 }, { altAtAgree: 15000 }), at({ altFt: 12000 }), false],
    ['2-1-15 a 1; H199; questions.md Q17 (no altitude at agreement: only within 300 ft)', agreed({ atAltFt: 10000 }), at({ altFt: 10250 }), true],
    ['2-1-15 a 1; H199; questions.md Q17', agreed({ atAltFt: 10000 }), at({ altFt: 11000 }), false],
    ['2-1-15 a 1 (time)', agreed({ atTime: 5000 }), { now: 5000 }, true],
    ['2-1-15 a 1', agreed({ atTime: 5000 }), { now: 4999 }, false],
    ['H199 (onFinalNm, the cleared approach\'s end)', agreed({ onFinalNm: 3 }, { facts: approach }), final(2.5), true],
    ['H199', agreed({ onFinalNm: 3 }, { facts: approach }), final(4), false],
    ['H199; questions.md Q17 (no approach: the surface\'s end)', agreed({ onFinalNm: 3 }, { facts: {
      lateral: ['ROUTE', { approach: null }], surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05' }] } }), final(3), true],
    ['H199; ADR 0172 §6; questions.md Q17 (no runway end: never)', agreed({ onFinalNm: 3 }), final(1), false],
  ];
  const failures = [];
  rows.forEach(([cite, flight, over, want], i) => {
    const got = triggerMet(flight, deepFreeze({ ...fixtureCtx(), ...over }));
    if (got !== want) failures.push(`row ${i} (${cite}): expected ${want}, got ${got}`);
  });
  assert.deepEqual(failures, []);
});

test('control is a registered flight fact', () => {
  assert.equal(FLIGHT_FACTS.control, control);
});
