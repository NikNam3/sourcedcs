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
const SIDES = ['210', '403', '204', '314', '308', '103', '302', '321', '407', '316', '600', '602', '721', '405', '310', '100', '400', '410'];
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

test('FLIGHT DECK is told where a towed jet is on its way', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  await k.sec(20);
  const { moving } = k.view(), first = moving['403'];
  assert.ok(gap(first, k.at('403')) < 3 && first.done > 0 && first.done < 1, JSON.stringify(first));
  await k.sec(5);
  assert.ok(k.view().moving['403'].done > first.done);
});

test('an elevator is free until a jet is towed to it, and while nobody stands on it', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  const free = Object.keys(k.view().lifts).filter(no => !k.view().lifts[no].by.length);
  assert.ok(free.length > 0 && Object.keys(k.view().lifts).length === 4);
  for (const side of ['308', '314']) k.type(HANDLER, SHIP, `AWAY ${side}`); // they stand on elevator 3; 2 and 4 are the players'
  k.type(HANDLER, SHIP, 'LOWER 403');
  for (let i = 0; i < 60 && k.side('403').to === null; i++) await k.sec(1);
  assert.ok(Object.values(k.view().lifts).some(l => l.by.includes('403')), JSON.stringify(k.view().lifts));
});

test('it keeps clear of a pilot\'s open wings, and stands while he taxis near its way', async () => {
  const k = kit().start(), W = require('../src/flight/ship/deck/way.js'), F14 = { type: 'F-14BU' };
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  await k.sec(20);
  const { way } = k.side('403'), p = W.along(way, (await seen(k, '403')).alongM + 16), across = (p.h + 90) * Math.PI / 180;
  const beside = (m) => [p.f + m * Math.cos(across), p.r + m * Math.sin(across), F14];
  k.pilots.set(71, beside(12)); // ten metres from middle to middle were enough before: a Tomcat's wing reaches 9.8
  await k.sec(12);
  const at = k.at('403');
  await k.sec(5);
  assert.ok(gap(at, k.at('403')) < 0.01, 'it stands');
  k.pilots.delete(71);
  k.gone(71);
  await k.sec(12);
  assert.ok(gap(at, k.at('403')) > 1, 'and goes on');
  const from = k.at('403'), far = 30;
  let m = far;
  k.pilots.set(72, [from.f, from.r + (from.r > 0 ? -far : far), F14]);
  await k.sec(8, () => { m -= 0.6; k.pilots.set(72, [from.f, from.r + (from.r > 0 ? -m : m), F14]); });
  const stopped = k.at('403');
  await k.sec(2, () => { m -= 0.6; k.pilots.set(72, [from.f, from.r + (from.r > 0 ? -m : m), F14]); });
  assert.ok(gap(stopped, k.at('403')) < 0.01, 'he moves: it stands');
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
  k.type(HANDLER, SHIP, 'AWAY 314'); // beside it on elevator 3
  k.type(HANDLER, SHIP, 'LOWER 308');
  await k.min(8);
  assert.equal(k.at('308').up, plan.hangar.upM);
  assert.ok(gap(k.at('308'), k.side('308').at) < 0.1, 'at its place there');
  for (const side of k.standing()) k.type(HANDLER, SHIP, `AWAY ${side}`); // the elevators are free
  k.type(HANDLER, SHIP, 'RAISE 308');
  let last = k.at('308'), most = 0;
  for (let i = 0; i < 200 && k.side('308').state !== 'RIDING'; i += 1) {
    await k.sec(1);
    most = Math.max(most, gap(last, k.at('308')));
    last = k.at('308');
  }
  assert.ok(most > 1 && most < 2.2, `${most} m in a second: it rolls`);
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

test('those that come late stand where others are to go: nobody is moved before all of them can be, and then in one moment', async () => {
  const k = kit(), late = ['602', '721', '100', '400', '410'], never = '600'; // seen in DCS on 2026-12-27: seven pairs stood in each other
  for (const side of [...late, never]) k.deck.wing.set(side, 0);
  k.start();
  await k.sec(3, () => { if (k.deck.orders.includes('look')) for (const side of late) k.deck.wing.set(side, idOf(side)); });
  await k.sec(40);
  const first = k.dcsHook.orders.slice(0, SIDES.length - 1).map(o => o.id).sort();
  assert.deepEqual(first, SIDES.filter(s => s !== never).map(idOf).sort());
  assert.equal(k.dcsHook.questions.filter(q => q.do === 'deck')[0].orders.length, first.length);
  k.deck.wing.set(never, idOf(never));
  await k.sec(40);
  assert.ok(gap(k.at(never), k.side(never).at) < 0.1, 'the last one when there is room for it');
});

test('one that is destroyed is off the deck for good: no display object takes its place, and nobody can tow it', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.dcsHook.destroy(idOf('403'));
  k.deck.wing.delete('403');
  k.dcsHook.destroy(idOf('308'));
  k.deck.wing.set('308', 0); // its group is still there
  await k.sec(25);
  for (const side of ['403', '308']) {
    assert.equal(k.side(side).state, 'LOST', side);
    assert.ok(!k.names().includes(side), side);
  }
  const { length } = k.dcsHook.orders;
  await k.min(1);
  assert.equal(k.dcsHook.orders.length, length);
  k.start();
  await k.min(1);
  assert.deepEqual([k.side('403').state, k.names().includes('403')], ['LOST', false], 'after a restart of crc-sync too');
});

test('what HANDLER orders begins at once, also right after another; until then it is shown as waiting', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 405 BS1');
  assert.deepEqual(k.view().waits, ['405']);
  await k.sec(3);
  assert.deepEqual([k.side('405').state, k.view().waits], ['TOWED', []]);
  k.type(HANDLER, SHIP, 'TOW 600 F2');
  await k.sec(3);
  assert.equal(k.side('600').state, 'TOWED');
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
