/* The jets of the air wing that are aircraft of the mission: they roll (flight-runtime/ships/deck/rolling.js, ground/on-deck.js; ADR 0229). The real store,
   orders and hook client over a fake DCS and a fake hook. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SHIP } from './helpers/ship-steer.mjs';
import { deckKit } from './helpers/deck-kit.mjs';

const require = createRequire(import.meta.url);
const { createGroundHook } = require('../src/ground/hook.js');
const { createFakeDeckHook } = require('./helpers/fake-deck-hook.js');
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { gap } = require('../src/flight/ship/deck/geometry.js');

const HANDLER = 'CV_HANDLER';
const SIDES = ['210', '403', '204', '314', '308', '103', '302', '321', '407', '316', '600', '602', '721', '100', '400', '410'];
const idOf = (side) => 1000 + Number(side);

function kit({ sides = SIDES } = {}) {
  const k = deckKit(), dcs = createFakeDeckHook();
  for (const side of sides) k.deck.wing.set(side, idOf(side));
  const seconds = k.onSecond;
  let hook;
  k.onSecond = () => { seconds(); dcs.step(); hook.tick(); };
  const start = k.start;
  k.start = () => {
    start();
    hook = createGroundHook({ evalHook: dcs.evalHook, linkUp: () => true, wallClock: { now: () => k.t.wall }, log: { info: () => {}, warn: (m, d) => k.logs.push(['warn', m, d]) } });
    k.decks.useHook(hook);
    return k;
  };
  return Object.assign(k, { dcsHook: dcs, at: (side) => dcs.at.get(idOf(side)), told: (side) => dcs.orders.filter(o => o.id === idOf(side)) });
}

test('they are told to start, then stand where the fact has them: on deck, or each at its own place in the hangar; only the rest are display objects', async () => {
  const k = kit().start();
  await k.sec(30);
  assert.deepEqual([...k.deck.started].sort(), [...SIDES].sort());
  assert.deepEqual(k.names(), k.standing().filter(s => !SIDES.includes(s)));
  for (const side of SIDES) {
    const { state, at } = k.side(side), seen = k.at(side);
    assert.equal(seen.up, state === 'STANDING' ? plan.upM : plan.hangar.upM, side);
    if (state === 'STANDING') assert.ok(gap(seen, at) < 0.1, side);
  }
  const below = SIDES.filter(s => k.side(s).state === 'HANGAR').map(s => k.at(s));
  assert.ok(below.length > 1 && below.every((a, i) => below.every((b, j) => i === j || gap(a, b) > 10)));
  const orders = k.dcsHook.orders.length;
  await k.min(2);
  assert.equal(k.dcsHook.orders.length, orders, 'nothing is told twice');
});

test('a tow is rolled, never put; it is over when DCS says so', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  const from = k.at('403');
  let last = from, most = 0;
  await k.min(4, () => { const now = k.at('403'); most = Math.max(most, gap(now, last)); last = now; });
  assert.ok(most > 1 && most < 2.2, `${most} m in a second`);
  assert.equal(k.side('403').state, 'STANDING');
  assert.ok(gap(k.at('403'), { f: 146.4, r: 10.5 }) < 0.1);
});

test('a whole respot: at the end every one stands where the panel shows it, and nobody came through another', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'RESPOT RECOVERY');
  let nearest = Infinity;
  await k.min(16, () => {
    const up = SIDES.filter(s => ['STANDING', 'TOWED'].includes(k.side(s).state)).map(s => k.at(s));
    for (const [i, a] of up.entries()) for (const b of up.slice(0, i)) nearest = Math.min(nearest, gap(a, b));
  });
  assert.ok(SIDES.every(s => k.side(s).state !== 'TOWED' && k.side(s).queue === null));
  for (const side of SIDES.filter(s => k.side(s).state === 'STANDING')) assert.ok(gap(k.at(side), k.side(side).at) < 0.1, side);
  assert.ok(nearest > 8, `${nearest} m apart`);
});

test('it waits for a player on its next metres, and goes on when he has gone', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  await k.sec(20);
  const { state, way } = k.side('403');
  assert.equal(state, 'TOWED');
  const { alongM } = await seen(k, '403'), W = require('../src/flight/ship/deck/way.js'), p = W.along(way, alongM + 16);
  k.pilots.set(71, [p.f, p.r]);
  await k.sec(10);
  const at = k.at('403');
  await k.sec(10);
  assert.ok(gap(at, k.at('403')) < 0.01 && gap(k.at('403'), p) > 8, 'it stands');
  assert.equal(k.side('403').state, 'TOWED');
  k.pilots.delete(71);
  k.gone(71);
  await k.min(4);
  assert.equal(k.side('403').state, 'STANDING');
});
const seen = async (k, side) => { const { objects } = await k.dcsHook.evalHook(`call(${JSON.stringify(JSON.stringify({ do: 'deckLook' }))})`); return objects.find(o => o.id === idOf(side)); };

test('a player takes one: it is out of sight; one below comes up with the elevator', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.pilots.set(71, [-11, 34]);
  await k.sec(5);
  const out = SIDES.find(s => k.side(s).state === 'OUT');
  assert.equal(k.at(out).up, plan.hangar.upM);
  k.type(HANDLER, SHIP, 'LOWER 308');
  await k.min(6);
  assert.equal(k.at('308').up, plan.hangar.upM);
  for (const side of k.standing()) k.type(HANDLER, SHIP, `AWAY ${side}`); // the elevators are free
  k.type(HANDLER, SHIP, 'RAISE 308');
  await k.sec(26);
  assert.equal(k.side('308').state, 'RIDING');
  assert.deepEqual([k.at('308').up, gap(k.at('308'), k.side('308').at) < 0.1], [plan.hangar.upM, true], 'on the elevator, below');
  await k.min(1);
  assert.deepEqual([k.side('308').state, k.at('308').up], ['STANDING', plan.upM]);
});

test('one DCS has no room for yet is no display object meanwhile, and is told when it comes', async () => {
  const k = kit();
  k.deck.wing.set('210', 0);
  k.start();
  await k.sec(30);
  assert.ok(!k.names().includes('210') && !k.deck.started.has('210'));
  k.deck.wing.set('210', idOf('210'));
  await k.sec(40);
  assert.ok(gap(k.at('210'), k.side('210').at) < 0.1);
});

test('after a restart of crc-sync a tow goes on where it is; after one of DCS all are told again', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  await k.sec(30);
  let last = k.at('403');
  k.start();
  await k.sec(40, () => { const now = k.at('403'); assert.ok(gap(now, last) < 2.2, 'no jump'); last = now; });
  k.dcsHook.restart();
  await k.min(2);
  assert.ok(SIDES.every(s => k.at(s)));
});

test('a hook too old for it moves none, and no display object is put beside them', async () => {
  const k = kit().start();
  k.dcsHook.version = true;
  await k.sec(40);
  assert.equal(k.dcsHook.orders.length, 0);
  assert.deepEqual(k.names(), k.standing().filter(s => !SIDES.includes(s)));
});

test('they are no tracks and no pilots', () => {
  const k = kit().start();
  assert.equal(k.decks.takesUnit({ name: `CRCDECK-${SHIP}-403` }), true);
  assert.equal(k.decks.takesUnit({ name: 'Whistleblower' }), false);
  assert.equal(k.decks.takesUnit({}), false);
});
