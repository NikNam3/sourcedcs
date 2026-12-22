// VFR to IFR adopts the callsign's filed plan (H193, B12; V26-PLAN-PICKUPS §4.8, Task 6; ADR 0191 §7; the human's Q4):
// a VFR flight that held the callsign kept the plan from posting; its first IFR clearance (row 11) or `IFR` typed
// (row 36) takes the one free plan with the callsign the hat's Facility receives, inside its window, in one item.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planKit, plan, answer, flightsNamed } from './helpers/plan-link-kit.mjs';
import { create, entry, ok } from './helpers/flight-store-kit.mjs';

/** A VFR VIPER11 on the ground at LTAG, made by clearance delivery before any plan came; then the plans `plans` arrive. */
function vfrThenPlans(plans, over = {}) {
  const k = planKit(over);
  ok(k.store, create('CD', 'VIPER11', { rules: 'VFR', airborne: false }));
  k.link.onPlans(answer(...plans));
  k.a = flightsNamed(k.store, 'VIPER11');
  assert.equal(k.a.length, 1, 'the VFR flight holds the callsign: the plan did not post');
  k.a = k.a[0].id;
  return k;
}
const planOf = (store, id) => store.world().flights[id].facts.plan;

test('the first IFR clearance adopts the plan: ACTIVE with its planRef, linked, active queued (row 11; H193)', () => {
  const { store, a, link } = vfrThenPlans([plan()]);
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  assert.deepStrictEqual([planOf(store, a).state, planOf(store, a).values.planRef], ['ACTIVE', 'dd1801/17']);
  assert.equal(store.world().flights[a].facts.rules.state, 'IFR');
  const l = store.planLinks.get('17');
  assert.deepStrictEqual([l.flightId, l.rerouted, l.consumed], [a, false, true], 'linked as adopted (consumed, H193)');
  assert.deepStrictEqual(store.outbox.list().map(e => [e.planId, e.status]), [['17', 'active']]);
  assert.deepStrictEqual(link.filedPlanOf(a), { departure: 'LTAG', destination: 'LTAG', route: 'TARSU KEMER' });
});

test('IFR typed adopts it FILED; the clearance then activates it (row 36, row 11; H193)', () => {
  const { store, a } = vfrThenPlans([plan()]);
  ok(store, entry(store, 'CD', a, 'rules', 'ifr'));
  assert.deepStrictEqual([planOf(store, a).state, planOf(store, a).values.planRef], ['FILED', 'dd1801/17']);
  assert.equal(store.planLinks.get('17').flightId, a);
  assert.deepStrictEqual(store.outbox.list(), [], 'FILED is the SOT\'s submitted: nothing to send');
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  assert.deepStrictEqual([planOf(store, a).state, planOf(store, a).values.planRef], ['ACTIVE', 'dd1801/17']);
});

test('two plans, or another Facility\'s plan: no adoption, never a first match (H193)', () => {
  const two = vfrThenPlans([plan(), plan({ id: 18 })]);
  ok(two.store, entry(two.store, 'CD', two.a, 'clearance', 'clear', { asFiled: true }));
  assert.deepStrictEqual([planOf(two.store, two.a).state, planOf(two.store, two.a).values.planRef], ['ACTIVE', null]);
  assert.equal(two.store.planLinks.get('17'), null);

  const away = vfrThenPlans([plan({ depAerodrome: 'LTAF' })]);
  ok(away.store, entry(away.store, 'CD', away.a, 'clearance', 'clear', { asFiled: true }));
  assert.equal(planOf(away.store, away.a).values.planRef, null, 'Konya\'s plan is not Incirlik\'s');
});

test('undo of IFR typed unlinks: the plan is free and posts once the callsign is free (H193; ADR 0175 §3)', () => {
  const { store, a, link } = vfrThenPlans([plan()]);
  ok(store, entry(store, 'CD', a, 'rules', 'ifr'));
  assert.equal(store.undo('CD', ['CD'], a).ok, true);
  assert.deepStrictEqual([planOf(store, a).state, planOf(store, a).values.planRef], ['NONE', null]);
  assert.equal(store.planLinks.get('17'), null, 'the plan is free again');
  ok(store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: a, reason: 'DROPPED' } });
  link.tick();
  const posted = flightsNamed(store, 'VIPER11').filter(f => f.life.state === 'ACTIVE');
  assert.deepStrictEqual(posted.map(f => f.planRef), ['dd1801/17']);
});

test('undo of the adopting clearance is refused: the SOT has the plan active (end review R3a I1 (a))', () => {
  const { store, a } = vfrThenPlans([plan()]);
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  const out = store.undo('CD', ['CD'], a);
  assert.deepStrictEqual([out.ok, out.refusal.refusal, out.refusal.detail], [false, 'UNDO_SUPERSEDED', 'plan dd1801/17 is active at the SOT']);
});

test('the Center covering an empty approach adopts that approach\'s pickup; a staffed approach keeps it (H284; ADR 0191 §2)', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { adoptableFor } = require('../src/flight-runtime/plans/adopt.js');
  const p = plan({ depAerodrome: 'LTXS' });
  const facility = { AP: 'INCIRLIK', CTR: 'ANKARA' };
  const route = { kind: 'pickup', facilityId: 'INCIRLIK', positionId: 'AP', leadMin: 45, purgeMin: 120 };
  const q = (empty) => ({ cache: { byCallsign: (c) => (c === 'VIPER11' ? [p] : []) }, links: { get: () => null },
    routing: { routePlan: () => route, facilityOf: (h) => facility[h] ?? null }, wallNow: Date.UTC(2026, 11, 8, 12, 0),
    cover: { coverOf: (pos) => (pos === 'AP' && empty ? ['CTR'] : []) } });
  const flight = { id: 'f1', callsign: 'VIPER11', facts: { plan: { state: 'NONE', values: { planRef: null } } } };
  assert.equal(adoptableFor(flight, 'CTR', q(true)), 'dd1801/17');
  assert.equal(adoptableFor(flight, 'CTR', q(false)), null, 'the approach is staffed: its own');
  assert.equal(adoptableFor(flight, 'AP', q(false)), 'dd1801/17');
  const filed = { ...flight, facts: { plan: { state: 'FILED', values: { planRef: 'dd1801/9' } } } };
  assert.equal(adoptableFor(filed, 'AP', q(false)), null, 'a flight with a plan adopts nothing');
});
