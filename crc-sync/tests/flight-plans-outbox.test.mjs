// The plan status outbox to the SOT (STATE-MODEL-PLAN-S2 Task 4, Task 11, P6; Review Focus 4; DES §5.2 plan, §5.9).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planKit, plan, answer, flush, flightsNamed } from './helpers/plan-link-kit.mjs';
import { entry, ok } from './helpers/flight-store-kit.mjs';

const SENDS = (sends) => sends.map(s => [s.domain, s.item, s.body]);
const drop = (hat, subjectId) => ({ source: 'controller', hat, sessionHats: [hat], end: { subjectId, reason: 'DROPPED' } });

/** A posted VIPER11 (plan 17) and VIPER12 (plan 18) in a kit. */
function posted(o) {
  const k = planKit(o);
  k.link.onPlans(answer(plan(), plan({ id: 18, aircraftId: 'VIPER12' })));
  k.a = flightsNamed(k.store, 'VIPER11')[0].id;
  k.b = flightsNamed(k.store, 'VIPER12')[0].id;
  return k;
}

test('activate sends active (DES §5.2 plan; Task 4)', async () => {
  const { store, a, sends, t } = posted();
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  assert.deepStrictEqual(store.outbox.list().map(e => ({ planId: e.planId, status: e.status, at: e.at })),
    [{ planId: '17', status: 'active', at: t.wall }]);
  await flush();
  assert.deepStrictEqual(SENDS(sends), [['flight-plans', 'dd1801', { op: 'status', id: 17, status: 'active' }]]);
  assert.deepStrictEqual(store.outbox.list(), []);
});

test('X IFR on a FILED plan sends cancelled: the pilot cancels before the clearance (AIM 5-1-15; ADR 0191 §7)', async () => {
  const { store, a, sends } = posted();
  ok(store, entry(store, 'CD', a, 'rules', 'vfr', { reason: 'cancel' }));
  assert.equal(store.world().flights[a].facts.plan.state, 'CANCELLED');
  await flush();
  assert.deepStrictEqual(SENDS(sends), [['flight-plans', 'dd1801', { op: 'status', id: 17, status: 'cancelled' }]]);
});

test('the status is queued in the item\'s own world write, never a second one (end review R3a M2)', () => {
  const { store, a, kit } = posted();
  const writes = [];
  const real = fs.writeFileSync;
  fs.writeFileSync = (file, text, ...rest) => {
    if (file === `${kit.files.world}.tmp`) writes.push(JSON.parse(text));
    return real.call(fs, file, text, ...rest);
  };
  try {
    ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  } finally {
    fs.writeFileSync = real;
  }
  const first = writes[0];
  assert.equal(first.records.find(r => r.id === a).facts.plan.state, 'ACTIVE');
  assert.deepStrictEqual(first.outbox.map(e => [e.planId, e.status]), [['17', 'active']], 'the first write holds both');
});

test('close sends closed: an ending record closes its ACTIVE plan in the same item (mid review R1 I5)', async () => {
  const { store, a, sends } = posted();
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  const end = ok(store, drop('CD', a));
  assert.ok(end.changes.some(c => c.ref.type === 'fact' && c.ref.fact === 'plan' && c.to.state === 'CLOSED'));
  await flush();
  assert.deepStrictEqual(sends.map(s => s.body.status), ['active', 'closed']);
  assert.deepStrictEqual(store.outbox.list(), []);
});

test('a FILED plan ending DROPPED sends nothing; nor does a flight without a planRef', async () => {
  const { store, b, sends } = posted();
  ok(store, drop('CD', b));
  const hand = ok(store, { source: 'controller', hat: 'CD', sessionHats: ['CD'], create: { callsign: 'COLT9', rules: 'VFR', airborne: false } });
  ok(store, entry(store, 'CD', hand.cause.subjectId, 'clearance', 'clear', { asFiled: true }));
  await flush();
  assert.deepStrictEqual(sends, []);
});

test('outbox survives restart: persisted, sent after a new store starts (Review Focus 4)', async () => {
  const down = posted({ sendAnswer: () => ({ ok: false, status: 0, error: 'unreachable' }) });
  ok(down.store, entry(down.store, 'CD', down.a, 'clearance', 'clear', { asFiled: true }));
  await flush();
  assert.equal(down.sends.length, 1);
  assert.deepStrictEqual(down.kit.worldFile().outbox.map(e => [e.planId, e.status]), [['17', 'active']]);
  assert.equal(down.logs.filter(l => l[1] === 'plan status not sent: retrying every 30 s').length, 1);

  const up = planKit({ kit: down.kit });
  await flush();
  assert.deepStrictEqual(SENDS(up.sends), [['flight-plans', 'dd1801', { op: 'status', id: 17, status: 'active' }]]);
  assert.deepStrictEqual(up.store.outbox.list(), []);
  assert.deepStrictEqual(up.kit.worldFile().outbox, []);
});

test('0, 403 and 5xx retry every 30 s, in order (Task 4)', async () => {
  const answers = [{ ok: false, status: 503, error: 'down' }, { ok: false, status: 403, error: 'no' }];
  const { store, a, b, sends, t, link } = posted({ sendAnswer: () => answers.shift() ?? { ok: true, seq: 2 } });
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  ok(store, entry(store, 'CD', b, 'clearance', 'clear', { asFiled: true }));
  await flush();
  assert.equal(sends.length, 1, 'one at a time');
  t.wall += 29999;
  link.tick();
  await flush();
  assert.equal(sends.length, 1, 'not before 30 s');
  t.wall += 1;
  link.tick();
  await flush();
  t.wall += 30000;
  link.tick();
  await flush();
  assert.deepStrictEqual(sends.map(s => s.body.id), [17, 17, 17, 18], 'the oldest first, until it goes');
  assert.deepStrictEqual(store.outbox.list(), []);
});

test('outbox drops a refusal: 409 dropped, logged, the next one sent (Review Focus 4; Task 4)', async () => {
  const { store, a, b, sends, logs } = posted({ sendAnswer: (body, n) => (n === 1
    ? { ok: false, status: 409, error: 'status active cannot follow active' } : { ok: true, seq: 3 }) });
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  ok(store, entry(store, 'CD', b, 'clearance', 'clear', { asFiled: true }));
  await flush();
  assert.deepStrictEqual(sends.map(s => [s.body.id, s.body.status]), [[17, 'active'], [18, 'active']]);
  const dropped = logs.filter(l => l[1] === 'plan status dropped: the SOT refused it');
  assert.equal(dropped.length, 1);
  assert.deepStrictEqual({ ...dropped[0][2], error: undefined }, { planId: '17', status: 'active', code: 409, error: undefined });
  assert.deepStrictEqual(store.outbox.list(), []);
});

test('SOT down never blocks an entry: the send hangs, apply returns at once (DES §5.9)', async () => {
  const { store, a, b, sends } = posted({ sendAnswer: () => new Promise(() => {}) });
  const first = store.apply(entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  const second = store.apply(entry(store, 'CD', b, 'clearance', 'clear', { asFiled: true }));
  assert.deepStrictEqual([first.ok, second.ok], [true, true]);
  assert.deepStrictEqual(store.outbox.list().map(e => e.planId), ['17', '18']);
  await flush();
  assert.equal(sends.length, 1, 'one send in flight');
  assert.equal(store.world().flights[b].facts.plan.state, 'ACTIVE');
});

test('a mission reset closes the session\'s open plans: VIPER11 airborne and ACTIVE ends MISSION_RESET, the outbox keeps closed (end review R3a C1; S6; Q39)', async () => {
  const k = posted({ sendAnswer: () => ({ ok: false, status: 0, error: 'unreachable' }) });
  const { store, a, b } = k;
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  ok(store, { source: 'world', subjectId: a, fact: 'surface', kind: 'airborne', args: {} });
  assert.equal(store.world().flights[a].facts.surface.state, 'AIRBORNE');
  store.resetForMission('M2');
  assert.deepStrictEqual(store.world().flights, {});
  assert.deepStrictEqual(store.outbox.list().map(e => [e.planId, e.status]), [['17', 'active'], ['17', 'closed']],
    'the closed is queued before the world goes, and kept across the reset; VIPER12\'s FILED plan sends nothing');
  assert.deepStrictEqual(k.kit.worldFile().outbox.map(e => e.status), ['active', 'closed']);
  assert.deepStrictEqual(store.planLinks.list().map(l => l.planId), ['17'], 'its link stays while an entry names it');
  const archive = JSON.parse(fs.readFileSync(`${k.kit.files.archive}/no-mission.json`, 'utf8'));
  const rec = (id) => archive.records.find(r => r.id === id);
  assert.deepStrictEqual([rec(a).life, rec(a).facts.plan.state], [{ state: 'ENDED', reason: 'MISSION_RESET' }, 'CLOSED']);
  assert.deepStrictEqual([rec(b).life, rec(b).facts.plan.state], [{ state: 'ENDED', reason: 'MISSION_RESET' }, 'FILED']);
});

test('after the reset the SOT gets active then closed, so the callsign can file again (end review R3a C1)', async () => {
  const FOLLOWS = { active: 'submitted', closed: 'active' };
  const status = { 17: 'submitted' };
  const { store, a, sends } = posted({ sendAnswer: (body) => {
    if (FOLLOWS[body.status] !== status[body.id]) return { ok: false, status: 409, error: 'order' };
    status[body.id] = body.status;
    return { ok: true, seq: 1 };
  } });
  ok(store, entry(store, 'CD', a, 'clearance', 'clear', { asFiled: true }));
  await flush();
  store.resetForMission('M2');
  await flush();
  assert.deepStrictEqual(sends.map(s => [s.body.id, s.body.status]), [[17, 'active'], [17, 'closed']]);
  assert.equal(status[17], 'closed');
  assert.deepStrictEqual(store.outbox.list(), []);
});
