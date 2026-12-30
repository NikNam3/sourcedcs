// The recovery Case DCS's own pilots fly, for PRIFLY (src/flight-runtime/ships/dcs-case.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDcsCase } = require('../src/flight-runtime/ships/dcs-case.js');
const SHIP = 'CVN72';

function kit() {
  const k = { now: 0, dcs: 3, name: 'Her', ids: 0, asked: [], knows: true, trackStore: { clears: 0 } };
  k.of = createDcsCase({ directory: { shipIds: () => [SHIP] }, ships: { unitNameOf: () => k.name }, trackStore: k.trackStore, wallClock: { now: () => k.now },
    orders: { ask(label, lua, done) { k.ids += 1; done(true, { ok: true, id: 900 + k.ids }); return true; } } });
  k.hook = { canSetApproach: () => k.knows, askCase(id, done) { k.asked.push(id); done(k.dcs); } };
  k.sec = (n) => { for (let i = 0; i < n; i += 1) { k.now += 1000; k.of.tick(); } };
  return k;
}

test('another Case than the one set is told, the same is not', () => {
  const k = kit();
  k.of.useHook(k.hook);
  k.sec(3);
  assert.deepEqual([1, 2, 3].map(set => k.of.of(SHIP, set)), [3, 3, null]);
  k.dcs = 1;
  k.sec(61);
  assert.deepEqual([1, 2, 3].map(set => k.of.of(SHIP, set)), [null, null, 2], 'crc-sync brings them in, DCS flies the pattern: Case II');
});

test('not known: no hook, a hook that cannot say, no ship, an old answer', () => {
  const k = kit();
  k.sec(5);
  assert.deepEqual([k.ids, k.of.of(SHIP, 1)], [0, null]);
  k.knows = false;
  k.of.useHook(k.hook);
  k.sec(5);
  assert.equal(k.ids, 0);
  k.knows = true;
  k.sec(3);
  assert.equal(k.of.of(SHIP, 1), 3);
  k.name = null;
  k.sec(200);
  assert.equal(k.of.of(SHIP, 1), null);
});

test('once a minute, and by her new object id after a mission load', () => {
  const k = kit();
  k.of.useHook(k.hook);
  k.sec(125);
  assert.deepEqual(k.asked, [901, 901, 901]);
  k.trackStore.clears = 1;
  k.sec(3);
  assert.deepEqual([k.asked.at(-1), k.ids], [902, 2]);
});
