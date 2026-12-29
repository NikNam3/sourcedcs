// The questions to the DCS side of the ground traffic (src/ground/hook.js, docs/adr/0221): when it counts as there, and what is sent again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createGroundHook } = require('../src/ground/hook.js');

const WAY = { key: 'w1', to: 'SPOT', points: [[1, 2], [3, 4]] };
function kit() {
  const t = { now: 100_000, up: true, version: 4, mission: 1, there: true };
  const asked = [];
  const logs = [];
  const evalHook = async (lua) => {
    const q = JSON.parse(JSON.parse(/call\((".*")\)$/.exec(lua)[1]));
    asked.push(q);
    if (!t.there) return { ok: false, why: 'no SourceGround hook' };
    if (q.do === 'hello') return { ok: true, version: t.version, mission: t.mission, ...(t.taxi ? { taxi: t.taxi } : {}), ...(t.catapult ? { catapult: t.catapult, approach: t.approach } : {}) };
    if (q.do === 'deckCase') return { ok: true, case: 3 };
    if (q.do === 'deckApproach') return { ok: true, isSet: true };
    if (q.do === 'deckTaxi') return { ok: true, status: 6, isTold: true, ...(q.catapult ? { isChosen: true } : {}) };
    if (q.do === 'look') return { ok: true, mission: t.mission, aircraft: (t.has ?? []).map(id => ({ id, alongM: 5, isSet: true })) };
    return { ok: true };
  };
  const hook = createGroundHook({ evalHook, linkUp: () => t.up, wallClock: { now: () => t.now }, log: { info: (m) => logs.push(m), warn: (m, d) => logs.push(`${m} ${d.reason ?? d.why}`) } });
  const second = async (n = 1) => { for (let i = 0; i < n; i += 1) { t.now += 1000; await hook.tick(); } };
  return { t, asked, logs, hook, second, sent: (what) => asked.filter(q => q.do === what) };
}

test('it is up once it said hello in our version, and not without it', async () => {
  const k = kit();
  assert.equal(k.hook.isUp(), false);
  await k.second();
  assert.equal(k.hook.isUp(), true);
  const other = kit();
  other.t.version = 1;
  await other.second(5);
  assert.equal(other.hook.isUp(), false);
  assert.equal(other.sent('hello').length, 1, 'not asked every second');
  assert.equal(other.logs.length, 1);
});

test('an order goes once, a changed one without the points it has, and all of it after the hook lost it', async () => {
  const k = kit();
  k.t.has = [7];
  await k.second();
  k.hook.drive(7, { way: WAY, stopM: 10, tower: 'TAXI' });
  await k.second(3);
  assert.equal(k.sent('drive').length, 1);
  assert.deepEqual(k.sent('drive')[0].orders, [{ id: 7, way: WAY, stopM: 10, tower: 'TAXI' }]);
  assert.equal(k.hook.of(7).alongM, 5);
  k.hook.drive(7, { way: WAY, stopM: 20, tower: 'TAXI' });
  await k.second();
  assert.deepEqual(k.sent('drive')[1].orders, [{ id: 7, way: { key: 'w1' }, stopM: 20, tower: 'TAXI' }]);
  k.t.has = [];
  await k.second(2);
  assert.deepEqual(k.sent('drive')[2].orders[0].way, WAY);
});

test('let go of, it is told so; a silent hook says nothing any more', async () => {
  const k = kit();
  k.t.has = [7];
  await k.second();
  k.hook.drive(7, { way: WAY, stopM: null, tower: 'GO' });
  await k.second();
  k.hook.forget(7);
  await k.second();
  assert.deepEqual(k.sent('forget'), [{ do: 'forget', ids: [7] }]);
  k.t.up = false;
  assert.equal(k.hook.isUp(), false);
  assert.equal(k.hook.of(7), null);
  k.t.up = true;
  k.t.there = false;
  await k.second(2);
  assert.equal(k.hook.isUp(), false);
});

test('another mission: no order of the last one is sent, its ids are others\' there', async () => {
  const k = kit();
  k.t.has = [7];
  await k.second();
  k.hook.drive(7, { way: WAY, stopM: 10, tower: 'TAXI' });
  await k.second();
  assert.equal(k.sent('drive')[0].mission, 1);
  k.t.mission = 2;
  await k.second();
  assert.equal(k.hook.isUp(), false);
  const before = k.sent('drive').length;
  await k.second(40);
  assert.equal(k.hook.mission(), 2);
  assert.equal(k.sent('drive').length, before);
  k.hook.drive(8, { way: WAY, stopM: 10, tower: 'TAXI' });
  await k.second();
  assert.deepEqual([k.sent('drive').at(-1).mission, k.sent('drive').at(-1).orders.map(o => o.id)], [2, [8]]);
});

test('the link away for a moment: they are held on, with the same orders', async () => {
  const k = kit();
  k.t.has = [7];
  await k.second();
  k.hook.drive(7, { way: WAY, stopM: 10, tower: 'TAXI' });
  await k.second();
  k.t.there = false;
  await k.second();
  k.t.there = true;
  await k.second(40);
  assert.equal(k.sent('forget').length, 0);
  assert.deepEqual(k.sent('drive').at(-1).orders[0], { id: 7, way: WAY, stopM: 10, tower: 'TAXI' });
});

test('one the hook still has from before a restart is let go only when nobody wants it for a minute', async () => {
  const k = kit();
  k.t.has = [7, 9];
  await k.second(20);
  k.hook.drive(7, { way: WAY, stopM: 10, tower: 'TAXI' });
  await k.second(20);
  assert.equal(k.sent('forget').length, 0);
  await k.second(30);
  assert.deepEqual(k.sent('forget')[0].ids, [9]);
});

test('an aircraft on a ship is let taxi once for each time it is asked, only by a hook that knows how, and not in another mission', async () => {
  const k = kit();
  const said = [];
  await k.second();
  assert.equal(k.hook.canTaxi(), false, 'an older hook');
  const now = kit();
  now.t.taxi = 1;
  await now.second();
  assert.equal(now.hook.canTaxi(), true);
  now.hook.letTaxi(9, 77, a => said.push(a));
  await now.second(3);
  assert.deepEqual(now.sent('deckTaxi'), [{ do: 'deckTaxi', mission: 1, shipId: 77, id: 9 }]);
  assert.deepEqual(said, [{ status: 6, isTold: true, isChosen: false }]);
  now.hook.letTaxi(9, 77, a => said.push(a));
  now.hook.missionLoaded();
  await now.second(40);
  assert.equal(now.sent('deckTaxi').length, 1);
});

test('the catapult it is to go to, the Case and the approach: asked once each, only of a hook that knows them', async () => {
  const old = kit();
  await old.second();
  assert.deepEqual([old.hook.canChooseCatapult(), old.hook.canSetApproach()], [false, false]);
  const k = kit();
  Object.assign(k.t, { taxi: 1, catapult: 1, approach: 1 });
  await k.second();
  assert.deepEqual([k.hook.canChooseCatapult(), k.hook.canSetApproach()], [true, true]);
  const said = [];
  k.hook.letTaxi(9, 77, a => said.push(a), 2);
  k.hook.askCase(77, a => said.push(a));
  k.hook.setApproach({ id: 9, shipId: 77, angels: 1.2, nm: 6 }, a => said.push(a));
  await k.second(5);
  assert.deepEqual(k.sent('deckTaxi'), [{ do: 'deckTaxi', mission: 1, shipId: 77, id: 9, catapult: 2 }]);
  assert.deepEqual(k.sent('deckCase'), [{ do: 'deckCase', mission: 1, shipId: 77 }]);
  assert.deepEqual(k.sent('deckApproach'), [{ do: 'deckApproach', mission: 1, shipId: 77, id: 9, inMin: 0, angels: 1.2, nm: 6 }]);
  assert.deepEqual(said, [{ status: 6, isTold: true, isChosen: true }, 3, true]);
});
