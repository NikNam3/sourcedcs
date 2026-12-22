// The rules and plan facts (STATE-MODEL-PLAN-S1 Task 4; docs/wip/DES-STATE-MODEL.md §5.2 rules, plan). Every row
// quotes its paragraph; inputs are deep-frozen by factTable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { grammarTable } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const rules = require('../src/flight/facts/rules.js');
const plan = require('../src/flight/facts/plan.js');
const rulesGrammar = require('../src/flight/grammar/rules.js');
const { initialOf } = require('../src/flight/fact-kit.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');

/** A ctx whose lookups answer `track` for every flight. */
const withTrack = (track) => ({ subjectId: 'F1', lookups: fixtureLookups({ track: () => track }) });
const inside = withTrack({ airborne: true, altFt: 3000, inSurfaceArea: true });

test('rules: initial needs the rules, no default (DES §5.2 rules)', () => {
  assert.deepEqual(rules.initialNeeds, ['rules']);
  assert.deepEqual(initialOf(rules, { rules: 'IFR' }), { state: 'IFR', values: {} });
  assert.deepEqual(initialOf(rules, { rules: 'SVFR' }), { state: 'SVFR', values: {} });
  assert.throws(() => initialOf(rules, {}), /rules/);
  assert.throws(() => initialOf(rules, { rules: 'XFR' }), /rules/);
});

test('rules: the transition table', (t) => {
  factTable(t, rules, [
    ['4-2-8', ['VFR', {}], 'ifr', {}, ['IFR']],
    ['4-2-8', ['SVFR', {}], 'ifr', {}, ['IFR']],
    ['4-2-8; questions.md Q4 a', ['IFR', {}], 'ifr', {}, 'BAD_TRANSITION'],
    ['4-2-8; questions.md Q4 b', ['VFR', {}], 'ifr', { pickup: true }, 'BAD_ARGS'],
    ['7-5-1', ['VFR', {}], 'svfr', {}, ['SVFR'], inside],
    ['7-5-1; questions.md Q4 c (no track: nothing proves the refusal)', ['VFR', {}], 'svfr', {}, ['SVFR']],
    ['7-5-1', ['VFR', {}], 'svfr', {}, 'SVFR_OUTSIDE_SURFACE_AREA', withTrack({ altFt: 3000, inSurfaceArea: false })],
    ['7-5-1', ['VFR', {}], 'svfr', {}, 'SVFR_OUTSIDE_SURFACE_AREA', withTrack({ altFt: 10000, inSurfaceArea: true })],
    ['7-5-1', ['VFR', {}], 'svfr', {}, ['SVFR'], withTrack({ altFt: 9900, inSurfaceArea: true })],
    ['7-5-1', ['IFR', {}], 'svfr', {}, 'BAD_TRANSITION'],
    ['7-5-1', ['SVFR', {}], 'svfr', {}, 'BAD_TRANSITION'],
    ['AIM 5-1-15', ['IFR', {}], 'vfr', { reason: 'cancel' }, ['VFR']],
    ['3-10-12 d, AIM 5-4-27', ['IFR', {}], 'vfr', { reason: 'initial' }, ['VFR']],
    ['7-5-6', ['SVFR', {}], 'vfr', { reason: 'climbToVfr' }, ['VFR']],
    ['14 CFR 91.157 (SVFR exists only in the surface area)', ['SVFR', {}], 'vfr', { reason: 'leftSurfaceArea' }, ['VFR']],
    ['7-5-6 (an SVFR flight has no IFR plan to cancel)', ['SVFR', {}], 'vfr', { reason: 'cancel' }, 'BAD_TRANSITION'],
    ['3-10-12 d (the overhead ends IFR, not SVFR)', ['SVFR', {}], 'vfr', { reason: 'initial' }, 'BAD_TRANSITION'],
    ['7-5-6 (an IFR flight does not leave SVFR)', ['IFR', {}], 'vfr', { reason: 'climbToVfr' }, 'BAD_TRANSITION'],
    ['14 CFR 91.157', ['IFR', {}], 'vfr', { reason: 'leftSurfaceArea' }, 'BAD_TRANSITION'],
    ['AIM 5-1-15', ['VFR', {}], 'vfr', { reason: 'cancel' }, 'BAD_TRANSITION'],
    ['AIM 5-1-15; questions.md Q4 b', ['IFR', {}], 'vfr', {}, 'BAD_ARGS'],
    ['AIM 5-1-15; questions.md Q4 b', ['IFR', {}], 'vfr', { reason: 'bored' }, 'BAD_ARGS'],
  ]);
});

test('rules: writers and cites (DES §5.6)', () => {
  assert.deepEqual(rules.writers.ifr, [{ by: 'clearanceIssuer' }, { by: 'world' }]);
  assert.deepEqual(rules.writers.svfr, { by: 'controlHolder' });
  assert.deepEqual(rules.writers.vfr, [{ by: 'controlHolder' }, { by: 'world' }]);
  assert.match(rules.cites.vfr, /AIM 5-1-15/);
  assert.match(rules.cites.vfr, /3-10-12 d/);
  assert.match(rules.cites.vfr, /7-5-6/);
});

test('rules: the grammar', (t) => {
  grammarTable(t, rulesGrammar, [
    ['4-2-8', 'IFR', { kind: 'ifr', args: {} }],
    ['7-5-1', 'svfr', { kind: 'svfr', args: {} }],
    ['local (IFR cancel; AIM 5-1-15)', 'X IFR', { kind: 'vfr', args: { reason: 'cancel' } }],
    ['local (reported initial; 3-10-12 d)', 'INIT', { kind: 'vfr', args: { reason: 'initial' } }],
    ['7-5-6 (climb to VFR authorised)', 'X SVFR', { kind: 'vfr', args: { reason: 'climbToVfr' } }],
    ['local', 'IFR NOW', 'BAD_ARGS'],
  ]);
  assert.equal(rulesGrammar.fact, 'rules');
});

test('plan: initial NONE, the transition table', (t) => {
  assert.deepEqual(plan.initial(), { state: 'NONE', values: { planRef: null, arrivalAt: null } });
  factTable(t, plan, [
    ['H193 (posting); questions.md Q10', ['NONE', { planRef: null, arrivalAt: null }], 'file', { planRef: 'P42' },
      ['FILED', { planRef: 'P42' }]],
    ['H193', ['FILED', { planRef: 'P42', arrivalAt: null }], 'file', { planRef: 'P43' }, 'BAD_TRANSITION'],
    ['H193', ['NONE', { planRef: null, arrivalAt: null }], 'file', {}, 'BAD_ARGS'],
    ['H193', ['NONE', { planRef: null, arrivalAt: null }], 'file', { planRef: '' }, 'BAD_ARGS'],
    ['DES §5.2 plan (first IFR clearance)', ['NONE', { planRef: null, arrivalAt: null }], 'activate', {}, ['ACTIVE']],
    ['DES §5.2 plan (first IFR clearance)', ['FILED', { planRef: 'P42', arrivalAt: null }], 'activate', {},
      ['ACTIVE', { planRef: 'P42' }]],
    ['DES §5.2 plan', ['ACTIVE', { planRef: 'P42', arrivalAt: null }], 'activate', {}, 'BAD_TRANSITION'],
    ['H193; ADR 0191 §7 (VFR to IFR adopts the filed plan)', ['NONE', { planRef: null, arrivalAt: null }], 'activate', { planRef: 'P42' },
      ['ACTIVE', { planRef: 'P42' }]],
    ['H193 (a FILED plan is its own)', ['FILED', { planRef: 'P42', arrivalAt: null }], 'activate', { planRef: 'P43' }, 'BAD_ARGS'],
    ['H193', ['NONE', { planRef: null, arrivalAt: null }], 'activate', { planRef: '' }, 'BAD_ARGS'],
    ['4-8-8, 4-2-10', ['ACTIVE', { planRef: 'P42', arrivalAt: null }], 'awaitCancel', { arrivalAt: 5000 },
      ['AWAITING_CANCEL', { planRef: 'P42', arrivalAt: 5000 }]],
    ['4-8-8, 4-2-10', ['ACTIVE', { planRef: 'P42', arrivalAt: null }], 'awaitCancel', {}, 'BAD_ARGS'],
    ['4-8-8, 4-2-10', ['FILED', { planRef: 'P42', arrivalAt: null }], 'awaitCancel', { arrivalAt: 5000 }, 'BAD_TRANSITION'],
    ['DES §5.2 plan (landing at a towered field)', ['ACTIVE', { planRef: 'P42', arrivalAt: null }], 'close', {},
      ['CLOSED', { planRef: 'P42' }]],
    ['local (DES §5.1, AIM 5-1-15: the record ends)', ['AWAITING_CANCEL', { planRef: 'P42', arrivalAt: 5000 }], 'close', {},
      ['CLOSED', { planRef: 'P42', arrivalAt: 5000 }]],
    ['DES §5.2 plan', ['FILED', { planRef: 'P42', arrivalAt: null }], 'close', {}, 'BAD_TRANSITION'],
    ['AIM 5-1-15', ['ACTIVE', { planRef: 'P42', arrivalAt: null }], 'cancel', {}, ['CANCELLED', { planRef: 'P42' }]],
    ['AIM 5-1-15', ['AWAITING_CANCEL', { planRef: 'P42', arrivalAt: 5000 }], 'cancel', {}, ['CANCELLED', { arrivalAt: 5000 }]],
    ['AIM 5-1-15; ADR 0191 §7 (the pilot cancels before the clearance)', ['FILED', { planRef: 'P42', arrivalAt: null }], 'cancel', {},
      ['CANCELLED', { planRef: 'P42' }]],
    ['AIM 5-1-15', ['NONE', { planRef: null, arrivalAt: null }], 'cancel', {}, 'BAD_TRANSITION'],
    ['AIM 5-1-13', ['FILED', { planRef: 'P42', arrivalAt: null }], 'purge', {}, ['PURGED', { planRef: 'P42' }]],
    ['AIM 5-1-13', ['ACTIVE', { planRef: 'P42', arrivalAt: null }], 'purge', {}, 'BAD_TRANSITION'],
  ]);
});

test('plan: writers (DES §5.6) and its values check (DES §5.9)', () => {
  for (const k of ['file', 'activate', 'awaitCancel', 'close', 'purge']) assert.deepEqual(plan.writers[k], { by: 'world' }, k);
  assert.deepEqual(plan.writers.cancel, [{ by: 'anyPosition' }, { by: 'world' }]);
  assert.match(plan.persist.check({ state: 'FILED', values: { planRef: 1, arrivalAt: null } }), /planRef/);
  assert.match(plan.persist.check({ state: 'FILED', values: { planRef: 'P1' } }), /arrivalAt/);
  assert.equal(plan.persist.check({ state: 'FILED', values: { planRef: 'P1', arrivalAt: null } }), null);
  // DES §5.9 (final review 1 #6): what each state carries.
  assert.match(plan.persist.check({ state: 'FILED', values: { planRef: null, arrivalAt: null } }), /FILED without a planRef/);
  assert.match(plan.persist.check({ state: 'AWAITING_CANCEL', values: { planRef: 'P1', arrivalAt: null } }), /arrival/);
  assert.match(plan.persist.check({ state: 'NONE', values: { planRef: 'P1', arrivalAt: null } }), /NONE with a plan/);
  assert.equal(plan.persist.check({ state: 'ACTIVE', values: { planRef: null, arrivalAt: null } }), null);
});

test('rules and plan are registered flight facts', () => {
  assert.equal(FLIGHT_FACTS.rules, rules);
  assert.equal(FLIGHT_FACTS.plan, plan);
});
