// Filed plans on flight records (STATE-MODEL-PLAN-S2 Task 11; ADR 0175; H193; questions.md Q13, Q15, Q20, Q21,
// Q35, Q38-Q40; mid review R2 M3, R1 I5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { planKit, plan, answer, MIN, flightsNamed } from './helpers/plan-link-kit.mjs';
import { create, entry, ok, directoryOf } from './helpers/flight-store-kit.mjs';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createPlanRouting } = require('../src/flight-runtime/plans/routing.js');
const { createDirectory } = require('../src/facility/directory.js');

const only = (store, callsign) => {
  const list = flightsNamed(store, callsign);
  assert.equal(list.length, 1, `one ${callsign}`);
  return list[0];
};
const live = (store) => Object.values(store.world().flights).filter(f => f.life.state === 'ACTIVE');
/** What Task 12 does: the controller's create, its spec through `adopt`. */
const adoptVia = (link, input) => ({ ...input, create: link.adopt({ hat: input.hat, create: input.create }) });

test('posts a tower-field IFR plan as a HELD flight with planRef (ADR 0175 §1-3, §7; S3, S4; Q20, Q21)', () => {
  const { store, link, kit } = planKit();
  link.onPlans(answer(plan(), plan({ id: 18, aircraftId: 'VIPER12', flightRules: 'Y' })));
  const f = only(store, 'VIPER11');
  assert.equal(f.planRef, 'dd1801/17');
  assert.deepStrictEqual([f.facts.rules.state, f.facts.plan.state, f.facts.plan.values.planRef], ['IFR', 'FILED', 'dd1801/17']);
  assert.deepStrictEqual([f.facts.control.state, f.facts.control.values.holder], ['HELD', 'CD'], 'S3: the posting target holds');
  assert.deepStrictEqual(f.aircraft, { type: 'F16', wake: 'M', equipment: 'SDG', military: true });
  assert.match(f.beacon, /^[0-7]{4}$/);
  assert.equal(kit.codeAllocator.holderOf(f.beacon), f.id, 'ADR 0175 §7: minted at posting, held by the flight');
  assert.equal(store.items(f.id)[0].source, 'world');
  assert.equal(only(store, 'VIPER12').facts.rules.state, 'IFR', 'H193, Q38: Y posts as IFR');
  assert.deepStrictEqual(store.planLinks.get('17'), { flightId: f.id, noted: null, acked: null, rerouted: false, consumed: false });
  assert.equal(link.planTargetOf(f.id), 'CD');
  assert.deepStrictEqual(link.filedPlanOf(f.id), { departure: 'LTAG', destination: 'LTAG', route: 'TARSU KEMER' });
  const filed = link.filedOf(f.id);
  const planNote = link.planNoteOf(f.id);
  assert.deepStrictEqual({ ...filed, eobtMission: undefined }, { route: 'TARSU KEMER', altitude: 'F250', departure: 'LTAG',
    destination: 'LTAG', eobtReal: Date.UTC(2026, 11, 8, 12, 30), eobtMission: undefined });
  assert.equal(filed.eobtMission, filed.eobtReal + (kit.t.now - kit.t.wall), 'ADR 0079: the same instant on the mission clock');
  assert.equal(planNote, null);

  // CD clears it; the plan is then ACTIVE (DES §5.2 plan)
  ok(store, entry(store, 'CD', f.id, 'clearance', 'clear', { asFiled: true }));
  assert.equal(store.world().flights[f.id].facts.plan.state, 'ACTIVE');
  assert.equal(link.planTargetOf(f.id), null, 'the plan target is FILED only');

  // a second answer posts nothing more (one flight per plan, ADR 0175 §3)
  link.onPlans(answer(plan(), plan({ id: 18, aircraftId: 'VIPER12', flightRules: 'Y' })));
  assert.equal(live(store).length, 2);
});

test('V never posts; Z never posts; a passed plan and a plan not submitted do not post (ADR 0175 §1-2; H193, Q38)', () => {
  const { store, link, logs, t } = planKit();
  link.onPlans(answer(
    plan({ id: 1, aircraftId: 'VFR1', flightRules: 'V' }),
    plan({ id: 2, aircraftId: 'ZULU1', flightRules: 'Z' }),
    plan({ id: 4, aircraftId: 'ACT1', status: 'active' }),                 // crc-sync's own status re-read
    plan({ id: 5, aircraftId: 'LATE1', depTime: '0930' }),                 // past 1130Z + 120 min
    plan({ id: 6, aircraftId: 'EARLY1', depTime: '1300' }),                // the window opens 1215Z
  ));
  assert.deepStrictEqual(live(store), []);
  assert.equal(logs.filter(l => l[1] === 'filed plan past its time: not posted').length, 1);
  link.tick();
  assert.equal(logs.filter(l => l[1] === 'filed plan past its time: not posted').length, 1, 'logged once');
  t.wall += 15 * MIN;
  link.tick();
  assert.deepStrictEqual(live(store).map(f => f.callsign), ['EARLY1'], 'the window opened: the next tick posts');
  link.onPlans({ state: 'OK', value: [], asOf: 'x', old: true });
  t.wall += MIN;
  link.tick();
  assert.equal(live(store).length, 1, 'a stale answer never posts');
});

test('a live flight with the callsign stops the post; a hand-made flight consumes the plan (ADR 0175 §3, I6)', () => {
  const { store, link } = planKit();
  const hand = ok(store, create('CD', 'VIPER11')).cause.subjectId;
  link.onPlans(answer(plan()));
  assert.deepStrictEqual(flightsNamed(store, 'VIPER11').map(f => f.id), [hand], 'the CD-made one wins');
  ok(store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: hand, reason: 'DROPPED' } });
  link.tick();
  assert.equal(flightsNamed(store, 'VIPER11').length, 2, 'made before the plan was known: it posts after the drop');

  // I6: made while the plan is known (outside the window, so it adopts nothing), dropped: the plan never posts
  const b = planKit();
  b.link.onPlans(answer(plan({ id: 30, aircraftId: 'COLT1', depTime: '1400' })));
  const colt = ok(b.store, create('CD', 'COLT1')).cause.subjectId;
  assert.deepStrictEqual(b.store.planLinks.get('30'), { flightId: colt, noted: null, acked: null, rerouted: false, consumed: true });
  ok(b.store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], end: { subjectId: colt, reason: 'DROPPED' } });
  b.t.wall += 2 * 60 * MIN;
  b.link.tick();
  assert.equal(flightsNamed(b.store, 'COLT1').length, 1);
});

test('amend before any entry changes only filed (ADR 0175 §4)', () => {
  const { store, link } = planKit();
  link.onPlans(answer(plan()));
  const f = only(store, 'VIPER11');
  const items = store.items(f.id).length;
  link.onPlans(answer(plan({ route: 'MANAZ', depTime: '1245', amendedAt: '2026-12-08T11:50:00.000Z' })));
  assert.equal(store.items(f.id).length, items, 'no item');
  assert.equal(only(store, 'VIPER11').id, f.id);
  assert.deepStrictEqual([link.filedOf(f.id).route, link.filedOf(f.id).eobtReal, link.planNoteOf(f.id)],
    ['MANAZ', Date.UTC(2026, 11, 8, 12, 45), null]);
});

test('amend after an entry raises CHANGED until a controller entry acknowledges it (ADR 0175 §4, I2; Q39)', () => {
  const { store, link } = planKit();
  link.onPlans(answer(plan()));
  const f = only(store, 'VIPER11').id;
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 50 }));
  const amended = plan({ route: 'MANAZ', amendedAt: '2026-12-08T11:50:00.000Z' });
  link.onPlans(answer(amended));
  assert.equal(link.planNoteOf(f), 'CHANGED');
  assert.equal(link.filedOf(f).route, 'MANAZ', 'H193: later amends shown');
  ok(store, entry(store, 'CD', f, 'vertical', 'maintain', { alt: 60 }));
  assert.equal(link.planNoteOf(f), null, 'acknowledged');
  link.onPlans(answer(amended));
  assert.equal(link.planNoteOf(f), null, 'the acknowledged version raises nothing');
  link.onPlans(answer(plan({ route: 'KEMER', amendedAt: '2026-12-08T11:55:00.000Z' })));
  assert.equal(link.planNoteOf(f), 'CHANGED', 'another version does');
  assert.equal(store.world().flights[f].facts.plan.state, 'FILED');
});

test('gone untouched ends PLAN_GONE; gone while FILED ends it touched too (H193); gone while ACTIVE is CANCELLED', () => {
  const { store, link } = planKit();
  link.onPlans(answer(plan(), plan({ id: 18, aircraftId: 'VIPER12' }), plan({ id: 19, aircraftId: 'VIPER13' })));
  const [a, b, c] = ['VIPER11', 'VIPER12', 'VIPER13'].map(cs => only(store, cs).id);
  ok(store, entry(store, 'CD', b, 'vertical', 'maintain', { alt: 50 }));
  ok(store, entry(store, 'CD', c, 'clearance', 'clear', { asFiled: true }));
  link.onPlans(answer());
  const w = store.world().flights;
  assert.deepStrictEqual([w[a].life, w[a].facts.plan.state], [{ state: 'ENDED', reason: 'PLAN_GONE' }, 'FILED']);
  assert.deepStrictEqual(w[b].life, { state: 'ENDED', reason: 'PLAN_GONE' }, 'ADR 0175 §4: pinned or not');
  assert.equal(w[c].life.state, 'ACTIVE');
  assert.equal(link.planNoteOf(c), 'CANCELLED');
  assert.equal(link.filedOf(c).route, 'TARSU KEMER', 'the last filed data is kept');
  link.tick();
  assert.equal(live(store).length, 1);
});

test('purge after planPurgeMin, not within 5 min of a controller item, never a hand-made one (AIM 5-1-13; ADR 0175 §6; Q15, Q40)', () => {
  const { store, link, t } = planKit();
  link.onPlans(answer(plan(), plan({ id: 18, aircraftId: 'VIPER12' })));
  const a = only(store, 'VIPER11').id;
  const adopted = adoptVia(link, create('CD', 'VIPER12'));
  assert.equal(adopted.create.planRef, undefined, 'plan 18 is posted: no flight adopts it');
  const due = Date.UTC(2026, 11, 8, 12, 30) + 120 * MIN;
  t.wall = due - 1;
  link.tick();
  assert.equal(store.world().flights[a].life.state, 'ACTIVE');
  t.now += 1000;
  ok(store, entry(store, 'CD', a, 'vertical', 'maintain', { alt: 50 }));
  t.wall = due;
  t.now += 5 * MIN - 1;
  link.tick();
  assert.equal(store.world().flights[a].life.state, 'ACTIVE', 'the edit grace');
  t.now += 1;
  link.tick();
  const fl = store.world().flights[a];
  assert.deepStrictEqual([fl.life, fl.facts.plan.state], [{ state: 'ENDED', reason: 'PURGED' }, 'PURGED']);
  assert.ok(store.outbox.list().some(e => e.planId === '17' && e.status === 'purged'));

  // an adopted flight is never purged
  const b = planKit();
  b.link.onPlans(answer(plan({ id: 40, aircraftId: 'COLT2', flightRules: 'Z' })));
  const colt = ok(b.store, adoptVia(b.link, create('CD', 'COLT2'))).cause.subjectId;
  b.t.wall = due + 60 * MIN;
  b.t.now += 60 * MIN;
  b.link.tick();
  assert.equal(b.store.world().flights[colt].life.state, 'ACTIVE');
});

test('adopt on create: the hat\'s Facility, the window, I/Y/Z; a client planRef is dropped (H193; Q13, Q38)', () => {
  const { store, link } = planKit();
  link.onPlans(answer(plan({ id: 50, aircraftId: 'ZULU1', flightRules: 'Z' }), plan({ id: 51, aircraftId: 'LATER1', depTime: '1500' }),
    plan({ id: 52, aircraftId: 'VFR2', flightRules: 'V' })));
  const input = adoptVia(link, create('CD', 'zulu1', { planRef: 'dd1801/99' }));
  assert.equal(input.create.planRef, 'dd1801/50');
  const item = ok(store, input);
  const f = store.world().flights[item.cause.subjectId];
  assert.deepStrictEqual([f.facts.plan.state, f.facts.plan.values.planRef], ['FILED', 'dd1801/50'], 'filed in the same item');
  assert.deepStrictEqual(store.planLinks.get('50'), { flightId: f.id, noted: null, acked: store.planLinks.get('50').acked,
    rerouted: false, consumed: true });
  assert.equal(store.planLinks.get('50').acked.aircraftId, 'ZULU1', 'the version the controller worked');
  assert.equal(link.planTargetOf(f.id), 'CD', 'the plan routes to CD');
  assert.equal(adoptVia(link, create('CD', 'LATER1')).create.planRef, undefined, 'outside the window');
  assert.equal(adoptVia(link, create('CD', 'VFR2')).create.planRef, undefined, 'V is lookup data only');
  assert.equal(adoptVia(link, create('KONYA_CD', 'LATER1')).create.planRef, undefined, 'another Facility');
  assert.equal(Object.hasOwn(adoptVia(link, create('CD', 'NOPLAN', { planRef: 'dd1801/7' })).create, 'planRef'), false);
});

test('re-route is end plus post; a rename is too (ADR 0175 §8, §9; Q15)', () => {
  const { store, link } = planKit();
  link.onPlans(answer(plan()));
  const old = only(store, 'VIPER11').id;
  link.onPlans(answer(plan({ depAerodrome: 'LTAN', amendedAt: '2026-12-08T11:50:00.000Z' })));
  assert.deepStrictEqual(store.world().flights[old].life, { state: 'ENDED', reason: 'REROUTED' });
  const now = live(store);
  assert.equal(now.length, 1);
  assert.deepStrictEqual([now[0].callsign, now[0].facts.control.values.holder, now[0].facts.plan.values.planRef],
    ['VIPER11', 'KONYA_CD', 'dd1801/17']);
  assert.deepStrictEqual(store.planLinks.get('17'), { flightId: now[0].id, noted: null, acked: null, rerouted: false, consumed: false });

  link.onPlans(answer(plan({ depAerodrome: 'LTAN', aircraftId: 'VIPER21', amendedAt: '2026-12-08T11:55:00.000Z' })));
  assert.deepStrictEqual(live(store).map(f => [f.callsign, f.facts.control.values.holder]), [['VIPER21', 'KONYA_CD']]);

  // touched: no re-route, a CHANGED note
  const f = live(store)[0].id;
  ok(store, entry(store, 'KONYA_CD', f, 'vertical', 'maintain', { alt: 50 }));
  link.onPlans(answer(plan({ depAerodrome: 'LTAG', aircraftId: 'VIPER21', amendedAt: '2026-12-08T11:58:00.000Z' })));
  assert.deepStrictEqual(live(store).map(x => x.id), [f]);
  assert.equal(link.planNoteOf(f), 'CHANGED');
});

test('a mission reset posts a plan in its window again, unless its status is still to be sent (ADR 0175 §9; S6, Q39)', () => {
  const { store, link } = planKit({ sendAnswer: () => new Promise(() => {}) });
  link.onPlans(answer(plan(), plan({ id: 18, aircraftId: 'VIPER12' })));
  ok(store, entry(store, 'CD', only(store, 'VIPER12').id, 'clearance', 'clear', { asFiled: true }));
  store.resetForMission('M2');
  assert.deepStrictEqual(live(store), []);
  link.tick();
  assert.deepStrictEqual(live(store).map(f => f.callsign), ['VIPER11'], 'plan 18 waits on its `active`: it is not posted again');
});

test('routing: the one CD working the field, OPS beside it or not; the catch-all\'s pickup goes to its one CTR (Q21; ADR 0175 §1, 0191 §1)', () => {
  const r = createPlanRouting(directoryOf(['incirlik', 'center', 'konya']));
  assert.deepStrictEqual(r.routeField('LTAG'), { facilityId: 'INCIRLIK', positionId: 'CD', pickup: false, leadMin: 45, purgeMin: 120 });
  assert.deepStrictEqual(r.routeField('LTAZ'), { facilityId: 'KONYA', positionId: 'KONYA_CD', pickup: false, leadMin: 45, purgeMin: 120 });
  assert.deepStrictEqual(r.routeField('OLKA'), { facilityId: 'CENTER', positionId: 'CTR', pickup: true, leadMin: 45, purgeMin: 120 });
  assert.equal(r.routeField('*'), null);
  const incirlik = JSON.parse(fs.readFileSync(new URL('./fixtures/facility-s2/efsp-facility-incirlik.json', import.meta.url), 'utf8'));
  incirlik.fields.LTAG.positions = incirlik.fields.LTAG.positions.filter(p => p !== 'OPS');
  incirlik.planPurgeMin = 90;
  const noOps = createPlanRouting(createDirectory([{ config: incirlik }]));
  assert.deepStrictEqual(noOps.routeField('LTAG'), { facilityId: 'INCIRLIK', positionId: 'CD', pickup: false, leadMin: 45, purgeMin: 90 });
});

test('routing: a field without a CD posts to its one GC: Konya (ADR 0212)', () => {
  const r = createPlanRouting(createDirectory([{ config: shipped('konya') }]));
  assert.deepStrictEqual(r.routeField('LTAN'), { facilityId: 'KONYA', positionId: 'KY_GC', pickup: false, leadMin: 45, purgeMin: 120 });
});

// --- pickups (V26-PLAN-PICKUPS §4.1, §11 Q1, Q5; ADR 0191 §1, §8) ---------------------------------------------------

const config = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/facility-s2/efsp-facility-${name}.json`, import.meta.url), 'utf8'));
const shipped = (name) => JSON.parse(fs.readFileSync(new URL(`../config/efsp-facility-${name}.json`, import.meta.url), 'utf8'));
/** Incirlik naming a satellite (explicit), the fixture Center with "*", and the shipped Damascus. */
const pickupDirectory = () => {
  const incirlik = config('incirlik');
  incirlik.planFields = ['LTAG', 'LTXS'];
  return createDirectory([{ config: incirlik }, { config: config('center') }, { config: shipped('damascus') }]);
};
/** A field owner answering from a table (field-owner.js's shape). */
const ownerTable = (table) => ({ ownerOf: (icao) => (Object.hasOwn(table, icao) ? table[icao] : null) });

test('routing step 1: a satellite a file names explicitly is a pickup to its one AP; its own field stays CD\'s', () => {
  const r = createPlanRouting(pickupDirectory(), { fieldOwner: ownerTable({ LTXS: { positionId: 'DAM' } }) });
  assert.deepStrictEqual(r.routeField('LTXS'), { facilityId: 'INCIRLIK', positionId: 'AP', pickup: true, leadMin: 45, purgeMin: 120 },
    'the explicit entry wins over the airspace owner (AIM 5-2-3)');
  assert.equal(r.routeField('LTAG').positionId, 'CD');
});

test('routing step 2: a field no file names goes to the owner of the airspace over it (Q1, "as the FAA")', () => {
  const r = createPlanRouting(pickupDirectory(), { fieldOwner: ownerTable({ OSAP: { positionId: 'DAM' }, LTAD: { positionId: 'AP' } }) });
  assert.deepStrictEqual(r.routeField('OSAP'), { facilityId: 'DAMASCUS', positionId: 'DAM', pickup: true, leadMin: 45, purgeMin: 120 });
  assert.deepStrictEqual(r.routeField('LTAD'), { facilityId: 'INCIRLIK', positionId: 'AP', pickup: true, leadMin: 45, purgeMin: 120 });
});

test('routing step 2: an owner that gives no IFR clearance (a tower Position) hands the pickup to its Facility\'s AP (4-3-4, AIM 5-2-3)', () => {
  const r = createPlanRouting(pickupDirectory(), { fieldOwner: ownerTable({ LTAD: { positionId: 'LC' }, LTAE: { positionId: 'GC' } }) });
  assert.deepStrictEqual(r.routeField('LTAD'), { facilityId: 'INCIRLIK', positionId: 'AP', pickup: true, leadMin: 45, purgeMin: 120 });
  assert.equal(r.routeField('LTAE').positionId, 'AP');
});

test('routing: while the owner is unknown, no route (wait), never the catch-all', () => {
  const r = createPlanRouting(pickupDirectory(), { fieldOwner: { ownerOf: () => 'unknown' } });
  assert.equal(r.routeField('OSAP'), null);
  assert.equal(r.routeField('ZZZZ'), null);
  assert.equal(r.routeField('LTXS').positionId, 'AP', 'an explicit field needs no owner');
});

test('routing step 3: ZZZZ, a typo, nobody\'s airspace and several owners go to the catch-all\'s one CTR; several is logged once', () => {
  const logs = [];
  const r = createPlanRouting(pickupDirectory(), { fieldOwner: ownerTable({ LTBB: { several: ['CTR', 'DAM'] } }),
    log: { warn: (m, d) => logs.push([m, d]) } });
  const ctr = { facilityId: 'CENTER', positionId: 'CTR', pickup: true, leadMin: 45, purgeMin: 120 };
  for (const f of ['ZZZZ', 'LTQQ', 'LTBB']) assert.deepStrictEqual(r.routeField(f), ctr, f);
  r.routeField('LTBB');
  assert.deepStrictEqual(logs, [['plan field under several owners: the catch-all receives it', { field: 'LTBB', owners: ['CTR', 'DAM'] }]]);
});

test('routing: the shipped files send a ZZZZ plan to Ankara\'s planPickup and a Syrian field to DAM', () => {
  const names = ['incirlik', 'ankara', 'damascus', 'nicosia'];
  const r = createPlanRouting(createDirectory(names.map(n => ({ config: shipped(n) }))), { fieldOwner: ownerTable({ OSDI: { positionId: 'DAM' } }) });
  assert.deepStrictEqual([r.routeField('ZZZZ').facilityId, r.routeField('ZZZZ').positionId], ['ANKARA', 'LTAA15L']);
  assert.deepStrictEqual([r.routeField('OSDI').facilityId, r.routeField('OSDI').positionId], ['DAMASCUS', 'DAM']);
});

test('a plan from a ship no facility file has routes nowhere (Q5; ADR 0222); routePlan otherwise routes its field', () => {
  const r = createPlanRouting(pickupDirectory(), { fromShip: (p) => (p.otherInfo.includes('DEP/CVN72') ? { names: ['CVN72'] } : null) });
  assert.equal(r.routePlan(plan({ depAerodrome: 'ZZZZ', otherInfo: 'DEP/CVN72 DOF/261208' })), null);
  assert.equal(r.fromShip(plan({ depAerodrome: 'ZZZZ', otherInfo: 'DEP/CVN72 DOF/261208' })), true);
  assert.equal(r.routePlan(plan({ depAerodrome: 'ZZZZ' })).positionId, 'CTR', 'ZZZZ with no ship: the catch-all');
  assert.equal(r.routePlan(plan()).positionId, 'CD');
});

// --- pickups post (V26-PLAN-PICKUPS §4.2, §4.7; ADR 0191 §2, §5) -----------------------------------------------------

const satelliteDirectory = () => {
  const incirlik = config('incirlik');
  incirlik.planFields = ['LTAG', 'LTXS'];
  return createDirectory(['center', 'konya'].map(n => ({ config: config(n) })).concat([{ config: incirlik }]));
};
const holderOf = (f) => [f.facts.control.state, f.facts.control.values.holder];

test('a pickup posts like an own-field plan: HELD by its target, a beacon, plan FILED; its target is the plan target', () => {
  const { store, link, kit } = planKit();
  link.onPlans(answer(plan({ id: 3, aircraftId: 'PICK1', depAerodrome: 'OLKA' }), plan({ id: 4, aircraftId: 'PICKZ', depAerodrome: 'OLKA', flightRules: 'Z' })));
  const f = only(store, 'PICK1');
  assert.deepStrictEqual(holderOf(f), ['HELD', 'CTR']);
  assert.deepStrictEqual([f.facts.rules.state, f.facts.plan.state, f.facts.plan.values.planRef], ['IFR', 'FILED', 'dd1801/3']);
  assert.equal(kit.codeAllocator.holderOf(f.beacon), f.id, 'ADR 0175 §7: minted at posting');
  assert.equal(link.planTargetOf(f.id), 'CTR');
  assert.deepStrictEqual(flightsNamed(store, 'PICKZ'), [], 'Z never posts (H193)');
});

test('an empty approach\'s pickup posts HELD by the one Center covering it, decided at post time (H284); the plan target stays the AP', () => {
  let empty = true;
  const cover = { coverOf: (p) => (p === 'AP' && empty ? ['CTR'] : []), centersOf: (p) => (p === 'AP' ? ['CTR'] : []) };
  const { store, link } = planKit({ directory: satelliteDirectory(), cover });
  link.onPlans(answer(plan({ depAerodrome: 'LTXS' })));
  const f = only(store, 'VIPER11');
  assert.deepStrictEqual(holderOf(f), ['HELD', 'CTR']);
  assert.equal(link.planTargetOf(f.id), 'AP');
  empty = false;
  link.onPlans(answer(plan({ depAerodrome: 'LTXS', amendedAt: '2026-12-08T11:50:00.000Z' })));
  assert.deepStrictEqual(live(store).map(x => x.id), [f.id], 'a later sign-on at the approach does not move it');
  link.onPlans(answer(plan({ id: 18, aircraftId: 'VIPER12', depAerodrome: 'LTXS' })));
  assert.deepStrictEqual(holderOf(only(store, 'VIPER12')), ['HELD', 'AP'], 'a held approach holds its own');
});

test('own field to pickup field and back in one Facility: one end and one post each (B15, ADR 0191 §5)', () => {
  const { store, link } = planKit({ directory: satelliteDirectory() });
  link.onPlans(answer(plan()));
  const first = only(store, 'VIPER11');
  link.onPlans(answer(plan({ depAerodrome: 'LTXS', amendedAt: '2026-12-08T11:50:00.000Z' })));
  assert.deepStrictEqual(store.world().flights[first.id].life, { state: 'ENDED', reason: 'REROUTED' });
  assert.deepStrictEqual(live(store).map(holderOf), [['HELD', 'AP']]);
  const second = live(store)[0].id;
  link.onPlans(answer(plan({ depAerodrome: 'LTAG', amendedAt: '2026-12-08T11:55:00.000Z' })));
  assert.deepStrictEqual(store.world().flights[second].life, { state: 'ENDED', reason: 'REROUTED' });
  assert.deepStrictEqual(live(store).map(holderOf), [['HELD', 'CD']]);
  assert.equal(flightsNamed(store, 'VIPER11').length, 3);
});

test('a catch-all pickup re-filed from a field the airspace owner receives reposts there; touched it is a CHANGED note', () => {
  const fieldOwner = { ownerOf: (icao) => (icao === 'LTKA' ? { positionId: 'KONYA_AP' } : null) };
  const { store, link } = planKit({ routing: { fieldOwner } });
  link.onPlans(answer(plan({ depAerodrome: 'LTXX' })));
  assert.deepStrictEqual(holderOf(only(store, 'VIPER11')), ['HELD', 'CTR']);
  link.onPlans(answer(plan({ depAerodrome: 'LTKA', amendedAt: '2026-12-08T11:50:00.000Z' })));
  const now = live(store);
  assert.deepStrictEqual(now.map(holderOf), [['HELD', 'KONYA_AP']]);
  ok(store, entry(store, 'KONYA_AP', now[0].id, 'vertical', 'maintain', { alt: 50 }));
  link.onPlans(answer(plan({ depAerodrome: 'LTXX', amendedAt: '2026-12-08T11:55:00.000Z' })));
  assert.deepStrictEqual(live(store).map(x => x.id), [now[0].id]);
  assert.equal(link.planNoteOf(now[0].id), 'CHANGED');
});

test('a plan from a ship no facility file has posts nowhere, logged once (Q5; ADR 0222); ZZZZ without a ship goes to the catch-all', () => {
  const fromShip = (p) => (/DEP\/CVN72/.test(p.otherInfo) ? { names: ['CVN72'] } : null);
  const { store, link, logs } = planKit({ routing: { fromShip } });
  link.onPlans(answer(plan({ depAerodrome: 'ZZZZ', otherInfo: 'DEP/CVN72 DOF/261208' }),
    plan({ id: 18, aircraftId: 'VIPER12', depAerodrome: 'ZZZZ', otherInfo: 'DEP/FARM DOF/261208' })));
  link.tick();
  assert.deepStrictEqual(flightsNamed(store, 'VIPER11'), []);
  assert.equal(logs.filter(l => l[1] === 'filed plan from a ship no facility file works: not posted').length, 1);
  assert.deepStrictEqual(holderOf(only(store, 'VIPER12')), ['HELD', 'CTR']);
  assert.equal(adoptVia(link, create('CTR', 'VIPER11')).create.planRef, undefined, 'nor adopted by hand');
});

test('routing: a Center of several sectors: the sector over the field, else the one the file names (planPickup)', () => {
  const c = config('center');
  c.positions = ['N', 'S'];
  for (const k of ['positionRoles', 'sections', 'outbound', 'inbound', 'positionClasses', 'positionLetters', 'positionRadars']) c[k] = { N: c[k].CTR, S: c[k].CTR };
  c.create = ['N', 'S'];
  c.positionServices = {};
  c.planPickup = 'S';
  const r = createPlanRouting(createDirectory([{ config: c }]), { fieldOwner: ownerTable({ LTAN: { positionId: 'N' } }) });
  assert.equal(r.routeField('ZZZZ').positionId, 'S');
  assert.equal(r.routeField('LTAN').positionId, 'N');
});
