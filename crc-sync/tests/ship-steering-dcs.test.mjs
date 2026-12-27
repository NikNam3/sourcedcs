// An evening at sea: the air plan is set, the ships in a fake DCS sail what they are told (ADR 0224).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { steerKit, SHIP, NOW, CARRIER, STEERING } from './helpers/ship-steer.mjs';
import { MIN, degBetween, nmBetween, poseAt } from './ship-route-kit.mjs';
import { stationAt } from '../src/ship/stations.js';

const windowNow = (k, i) => k.fact('airPlan').values.windows[i];

/** Escorts beside her where the first route wants them. */
function placeEscorts(k, more = {}) {
  const at = NOW + 1000;
  for (const [id, name] of Object.entries(STEERING.escorts)) {
    const [bearingDeg, nm] = STEERING.formations.OPS[id];
    const p = stationAt(k.route(), { bearingDeg, nm, from: 'AXIS' }, at);
    k.dcs.add(name, { lat: p.lat, lon: p.lon, headingDeg: p.courseDeg, kt: p.kt, ...more[id] });
  }
}

test('a launch and a recovery: into the wind on time, straight while they are open, the escorts in station', async () => {
  const k = steerKit().start();
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: NOW + 30 * MIN, minutes: 15 });
  k.bridge('airPlan', 'add', { kind: 'RECOVERY', startAt: NOW + 50 * MIN, minutes: 20 });
  await k.sec(1);
  placeEscorts(k);
  const opened = {};
  const courses = [];
  let worst = 0;
  await k.min(75, () => {
    for (const w of k.fact('airPlan').values.windows) if (w.state === 'OPEN') { opened[w.id] ??= (k.t.now - NOW) / MIN; courses.push([w.id, k.her().headingDeg, k.her().kt]); }
    if (k.route() && k.t.now > NOW + 5 * MIN) worst = Math.max(worst, nmBetween(k.her(), poseAt(k.route(), k.t.now)));
  });
  assert.ok(opened.W1 < 31 && opened.W2 < 51, JSON.stringify(opened));
  for (const id of ['W1', 'W2']) {
    const all = courses.filter(c => c[0] === id).map(c => c[1]);
    assert.ok(all.every(c => degBetween(c, all[0]) < 1.5), `${id}: ${Math.min(...all)} to ${Math.max(...all)}`);
  }
  assert.ok(worst < 0.3, `${worst} NM off her route`);
  assert.deepEqual([windowNow(k, 0).state, windowNow(k, 1).state], ['DONE', 'DONE']);
  assert.deepEqual(k.logs, []);
  for (const id of Object.keys(STEERING.escorts)) assert.ok(k.off(id) < 0.35, `${id} ${k.off(id)}`);
  assert.equal(k.ships.formationOf(SHIP), 'FORMED');
});

test('BRIDGE orders another formation: every ship sails to her new station and keeps apart', async () => {
  const k = steerKit().start();
  await k.sec(1);
  placeEscorts(k);
  await k.min(3);
  k.bridge('shipOrder', 'form', { name: 'COLUMN' });
  let nearest = 9;
  await k.min(60, (i) => {
    if (i % 10) return;
    const all = [...k.dcs.ships.values()];
    for (const [n, a] of all.entries()) for (const b of all.slice(n + 1)) nearest = Math.min(nearest, nmBetween(a, b));
  });
  assert.ok(nearest > 0.45, `${nearest}`);
  assert.deepEqual(Object.keys(STEERING.escorts).map(id => k.escort(id).state), ['IN_STATION', 'IN_STATION', 'IN_STATION']);
});

test('`orders` false: the route is there to be seen, and DCS is told nothing', async () => {
  const k = steerKit({ steering: { orders: false } }).start();
  await k.min(2);
  assert.ok(k.route());
  assert.deepEqual([k.dcs.asked.length, k.steering.viewOf(SHIP).isOrdered], [0, false]);
});

test('every ten seconds one call for all; DCS silent or away: no pile, and it goes on by itself', async () => {
  const k = steerKit().start();
  await k.sec(1);
  placeEscorts(k);
  await k.min(2);
  assert.ok(k.dcs.asked.length >= 11 && k.dcs.asked.length <= 13, `${k.dcs.asked.length}`);
  assert.equal(k.dcs.asked.at(-1).length, 4);
  k.up.answers = false;
  await k.min(2);
  assert.ok(k.logs.length <= 4 && k.logs.every(([, m]) => m === 'DCS did not do it'), JSON.stringify(k.logs));
  assert.ok(k.orders.canAsk() || k.logs.length > 0);
  k.up.answers = true;
  const before = k.dcs.asked.length;
  await k.min(1);
  assert.ok(k.dcs.asked.length > before);
  k.up.link = false;
  const now = k.dcs.asked.length;
  await k.min(1);
  assert.equal(k.dcs.asked.length, now);
});

test('ships that share a group, or a name DCS does not know: left alone, said once', async () => {
  const k = steerKit().start();
  await k.sec(1);
  placeEscorts(k);
  k.dcs.ships.get(CARRIER).groupSize = 4;
  k.dcs.ships.get(STEERING.escorts.DDG1).groupSize = 4;
  await k.min(2);
  assert.equal(k.logs.length, 2, JSON.stringify(k.logs));
  assert.ok(k.logs.every(([, m]) => /shares her DCS group/.test(m)));
  k.dcs.ships.get(CARRIER).groupSize = 1;
  await k.sec(15);
  assert.ok(k.her().way.length > 0);
});

test('an escort is sunk: the others go on, nobody orders her', async () => {
  const k = steerKit().start();
  await k.sec(1);
  placeEscorts(k);
  await k.min(1);
  k.dcs.ships.delete(STEERING.escorts.DDG1);
  k.gone(k.escort('DDG1').unit);
  await k.sec(45);
  assert.equal(k.escort('DDG1').state, 'LOST');
  assert.deepEqual(k.dcs.asked.at(-1).length, 3);
  assert.deepEqual(k.logs, []);
});
