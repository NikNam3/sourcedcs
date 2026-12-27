// The one queue of orders to DCS (src/dcs-orders.js), shared by aircraft and ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { createDcsOrders } = createRequire(import.meta.url)('../src/dcs-orders.js');
const soon = () => new Promise(setImmediate);

function kit() {
  const k = { now: 0, up: true, sent: [], logs: [], done: [] };
  k.orders = createDcsOrders({ linkUp: () => k.up, wallClock: { now: () => k.now }, log: { warn: (m, d) => k.logs.push([m, d]) },
    evalLua: (lua) => new Promise((resolve, reject) => k.sent.push({ lua, resolve, reject })) });
  k.ask = (name, options) => k.orders.ask(name, `-- ${name}`, (ok, answer) => k.done.push([name, ok, answer]), options);
  return k;
}

test('three open at once, one more when one is answered; the answer comes with it', async () => {
  const k = kit();
  assert.deepEqual(['a', 'b', 'c', 'd'].map(n => k.ask(n)), [true, true, true, false]);
  await soon();
  assert.equal(k.sent.length, 3);
  k.sent[0].resolve({ ok: true, left: 'x' });
  await soon();
  assert.deepEqual(k.done, [['a', true, { ok: true, left: 'x' }]]);
  assert.equal(k.ask('d'), true);
});

test('a patient one leaves the last place free', async () => {
  const k = kit();
  assert.ok(k.ask('a'));
  assert.ok(k.ask('ships', { isPatient: true }));
  assert.equal(k.orders.canAsk({ isPatient: true }), false);
  assert.equal(k.ask('ships 2', { isPatient: true }), false);
  assert.ok(k.ask('go around'));
});

test('no answer: given up after ten seconds, nobody asks for thirty, a late answer counts for nothing', async () => {
  const k = kit();
  k.ask('a');
  await soon();
  k.now = 9_999; k.orders.tick();
  assert.deepEqual(k.done, []);
  k.now = 10_000; k.orders.tick();
  assert.deepEqual(k.done, [['a', false, null]]);
  k.sent[0].resolve({ ok: true });
  await soon();
  assert.equal(k.done.length, 1);
  assert.equal(k.ask('b'), false);
  k.now = 40_000;
  assert.equal(k.ask('b'), true);
});

test('refused, failed, unreadable: done once with false, and said', async () => {
  const k = kit();
  for (const n of ['a', 'b', 'c']) k.ask(n);
  await soon();
  k.sent[0].resolve({ ok: false, why: 'not there' });
  k.sent[1].reject(new Error('gone'));
  k.sent[2].resolve(null);
  await soon();
  assert.deepEqual(k.done.map(([n, ok]) => [n, ok]), [['a', false], ['b', false], ['c', false]]);
  assert.deepEqual(k.logs.map(([, d]) => d.why).sort(), ['gone', 'no answer to read', 'not there']);
});

test('no link, no order; a mission load forgets the open ones and the pause', async () => {
  const k = kit();
  k.up = false;
  assert.equal(k.ask('a'), false);
  k.up = true;
  for (const n of ['a', 'b', 'c']) k.ask(n);
  k.now = 10_000; k.orders.tick();
  assert.equal(k.done.length, 3);
  k.orders.missionLoaded();
  assert.ok(k.ask('d'));
  k.orders.missionLoaded();
  await soon();
  k.sent.at(-1).resolve({ ok: true });
  await soon();
  assert.equal(k.done.length, 3, 'the answer of a mission that is gone');
});
