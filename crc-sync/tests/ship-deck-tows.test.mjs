/* Tows that roll at once, wait before an elevator, and are looked for within a limit (ship/deck/{tows,way,no-way,stuck}.js; ADR 0235). What the human saw in the simulator on
   2026-12-28: jets that waited until all others had settled, an idle elevator, one towed round in a circle, and a RESPOT that did nothing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { rollingKit } from './helpers/deck-kit.mjs';
import { shipKit, deckFile, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { gapOf, isNearer } = require('../src/flight/ship/deck/outline.js');
const { gap, placeAt, isOnDeck } = require('../src/flight/ship/deck/geometry.js');
const { rowsOf } = require('../src/flight/ship/deck/rows.js');
const W = require('../src/flight/ship/deck/way.js');
const T = require('../src/flight/ship/deck/tows.js');
const L = require('../src/flight/ship/deck/lifts.js');
const { findOnce, whoIsIn } = require('../src/flight/ship/deck/no-way.js');
const { unstick } = require('../src/flight/ship/deck/stuck.js');
const { deckOf } = require('../src/flight/ship/deck/room.js');
const { deckInputs } = require('../src/flight/ship/deck-due.js');
const { deckView } = require('../src/flight/ship/deck-view.js');
const { shipInputs } = require('../src/flight/ship/due.js');

const HANDLER = 'CV_HANDLER', SEC = 1000;
const USE = { isLandingAreaClosed: true, isLandingAreaReady: false, launching: [] };
const STANDING = { state: 'STANDING', at: null, to: null, queue: null, isBelow: false, isLanded: false, isByHand: false, isLeft: false, mark: null };
const jet = (type, f, r, h, more = {}) => ({ ...STANDING, type, at: { f, r, h }, ...more });
const lifts = (more = {}) => Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: more[no] ?? 'AT_DECK', since: null }]));
const deckWith = (jets, more = {}) => ({ plan, setFor: 'BOTH', jets, units: [], landers: 0, lifts: lifts(), towed: {}, ...more });
const middleOf = (no) => { const [a, b] = plan.elevators[no].places.map(n => placeAt(plan, n)); return { f: (a.f + b.f) / 2, r: (a.r + b.r) / 2 }; };

/** Every second: who rolls, how near the nearest two are, and that nobody on deck is over an elevator that is not up. */
function watch(k) {
  const seen = { most: 0, near: Infinity, idle: 0, held: new Set(), over: new Set(), broken: new Set() };
  seen.look = () => {
    const { jets, lifts: all } = k.values(), up = k.sides.filter(s => ['STANDING', 'TOWED'].includes(jets[s].state)).map(s => ({ ...k.at(s), side: s, type: jets[s].type, isTowed: jets[s].state === 'TOWED' })), towed = up.filter(j => j.isTowed);
    seen.most = Math.max(seen.most, towed.length);
    seen.idle += towed.length ? 0 : 1;
    for (const a of towed) {
      for (const b of up) if (a !== b && gap(a, b) < 21) seen.near = Math.min(seen.near, gapOf(a, b));
      for (const no of Object.keys(all)) if (all[no].state !== 'AT_DECK' && gap(a, middleOf(no)) < 14) seen.over.add(`${a.side} over ${no}`);
      const { isHeld, isBlocked } = k.decks.towedOf(SHIP)[a.side] ?? {};
      if (isHeld && !isBlocked && jets[a.side].isBelow) seen.held.add(a.side);
    }
    for (const s of k.sides) if (jets[s].isLeft) seen.broken.add(s);
  };
  return seen;
}
const isDone = (k) => { const { jets, lifts: all, isRespotDue } = k.values(); return !isRespotDue && Object.values(jets).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state) && j.lift === null) && Object.values(all).every(l => l.state === 'AT_DECK'); };
async function until(k, minutes, isOver, seen) {
  let s = 0;
  for (; s < minutes * 60 && !isOver(); s += 1) { await k.sec(1); seen?.look(); }
  return s / 60;
}

test('a recovery: all that have a clear way roll at once, more than four, nobody comes near another, none is broken off, and it is done in ten minutes', async () => {
  const k = rollingKit().start(), seen = watch(k);
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'RESPOT RECOVERY');
  const took = await until(k, 20, () => isDone(k), seen);
  assert.ok(took < 11, `${took} minutes`);
  assert.ok(seen.most > 4, `${seen.most} at once`);
  assert.ok(seen.near > 0.5, `${seen.near} m`);
  assert.deepEqual([...seen.broken], []);
});

test('launch and recovery at once: jets set off for an elevator that comes back, none is over the hole, and none is broken off', async () => {
  const k = rollingKit().start(), seen = watch(k);
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'RESPOT BOTH');
  const took = await until(k, 30, () => isDone(k), seen);
  assert.ok(took < 16, `${took} minutes`);
  assert.deepEqual([...seen.over], []);
  assert.ok(seen.near > 0.5, `${seen.near} m`);
  assert.deepEqual([...seen.broken], []);
});

/** Six out of the stack at the stern are to go below, until one of them, or of those that make way for them, waits before its elevator. */
async function untilOneWaits() {
  const k = rollingKit().start(), waits = () => k.sides.find((s) => { const { isHeld, isBlocked } = k.decks.towedOf(SHIP)[s] ?? {}, { state, isBelow } = k.side(s); return state === 'TOWED' && isBelow && isHeld && !isBlocked && k.decks.towedOf(SHIP)[s].alongM > 5; });
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  for (const side of ['405', '310', '400', '410', '302', '308']) k.type(HANDLER, SHIP, `LOWER ${side}`);
  await until(k, 14, () => waits() !== undefined);
  assert.ok(waits(), 'one waits');
  return { k, side: waits() };
}

test('one that waits before the hole is stopped by HANDLER where it stands; ordered below again it gets there', async () => {
  const { k, side } = await untilOneWaits();
  k.type(HANDLER, SHIP, `TOWSTOP ${side}`);
  await k.sec(2);
  const { state, at } = k.side(side);
  assert.equal(state, 'STANDING');
  assert.ok(isOnDeck(plan, at) && Object.keys(plan.elevators).every(no => gap(at, middleOf(no)) > 14), JSON.stringify(at));
  k.type(HANDLER, SHIP, `LOWER ${side}`);
  await until(k, 12, () => k.side(side).state === 'HANGAR');
  assert.equal(k.side(side).state, 'HANGAR');
});

test('a player taxis onto the elevator while a jet waits for it: it stays off him, and goes below when he has left or by another one', async () => {
  const { k, side } = await untilOneWaits(), goal = k.side(side).to, isUp = () => ['STANDING', 'TOWED'].includes(k.side(side).state);
  let near = Infinity;
  k.pilots.set(9001, [goal.f, goal.r, { h: 0 }]);
  for (let s = 0; s < 150; s += 1) { await k.sec(1); if (isUp()) near = Math.min(near, gapOf({ ...k.at(side), type: k.side(side).type }, { ...goal, h: 0, type: 'FA18' })); }
  assert.ok(near > 1, `${near} m from him`);
  k.pilots.delete(9001);
  k.gone(9001);
  await until(k, 15, () => k.side(side).state === 'HANGAR');
  assert.equal(k.side(side).state, 'HANGAR');
});

test('where it waits before an elevator that is not up; by time alone it waits there too, and is not over until that is up', () => {
  const to = placeAt(plan, '11'), way = [Array.from({ length: 51 }, (_, i) => ({ f: to.f, r: to.r - 100 + 2 * i, h: 90 }))];
  const deck = (state) => deckWith({ 100: { ...jet('F14', to.f, to.r - 100, 90), state: 'TOWED', to, way, since: 0, isBelow: true } }, { lifts: lifts({ 1: state }) });
  assert.equal(T.waitsAt(deck('AT_DECK'), way, 0), Infinity);
  const at = T.waitsAt(deck('GOING_UP'), way, 0), stands = W.along(way, at);
  assert.ok(gap(stands, middleOf('1')) > 20 && gap(stands, middleOf('1')) < 28, JSON.stringify(stands));
  assert.equal(T.isTowOver(deck('GOING_UP'), '100', 300 * SEC), false);
  assert.ok(gap(T.underWay(deck('GOING_UP'), '100', 300 * SEC), stands) < 0.1);
  assert.equal(T.isTowOver(deck('AT_DECK'), '100', 300 * SEC), true);
});

test('one shut in by one that is shut in itself: that one is let out first', () => {
  const box = { 201: jet('F14', 0, 11, 0), 202: jet('F14', 0, -11, 0), 203: jet('F14', 20, 6, 0), 204: jet('F14', 20, -6, 0), 205: jet('F14', -20, 6, 0), 206: jet('F14', -20, -6, 0), 207: jet('F14', 40, 6, 0), 208: jet('F14', 40, -6, 0), 209: jet('F14', 20, 18, 0), 210: jet('F14', 20, -18, 0) };
  const deck = deckWith({ ...box, 721: jet('S3', 0, 0, 0, { queue: 1, to: { f: 100, r: 0, h: 0 }, isByHand: true }) }, { setFor: 'LAUNCH' });
  assert.equal(T.startOf({ ...deck, jets: { ...deck.jets, 203: { ...deck.jets['203'], queue: 0, isBelow: true } } }, '203', USE, 0), null, 'it does not get away itself');
  let moves = 0;
  for (let n = 0; n < 90 && !T.startOf(deck, '721', USE, 0); n += 1) {
    const found = unstick(deck, USE, 14_000);
    if (!found) continue;
    const [{ side, to }] = found.moves ?? [found];
    Object.assign(deck.jets[side], to ? { at: to } : { state: 'HANGAR', at: null });
    moves += 1;
  }
  assert.ok(moves >= 2 && T.startOf(deck, '721', USE, 0), `${moves} made way`);
});

test('those that wait have nowhere to go where the respot meant them to, for others stand there: they get out all the same when one makes way', () => {
  const goal = { f: 150, r: 8, h: 180 }, deck = deckWith({ 410: jet('FA18', -100, 34, -5), 403: jet('FA18', -110, 27, -5, { queue: 1, to: goal }), 400: jet('FA18', -117, 19, -5), 321: jet('FA18', -91, 4, -5), 312: jet('FA18', -101, 12, -5), 405: jet('FA18', goal.f, goal.r, 180) }, { setFor: 'RECOVERY' });
  let found = null;
  for (let n = 0; n < 20 && !found; n += 1) found = T.startOf(deck, '403', USE, 0) ? 'free' : unstick(deck, USE, 14_000);
  assert.ok(found === 'free' || found?.moves?.length === 1 || found?.way, JSON.stringify(found));
});

test('one that is shut in where it may stay is not kept waiting for ever: it stays, or goes to a place beside it', () => {
  const at = { f: 151, r: -11, h: 180 }, stand = '210 134,-5 403 118,11 204 170,5 314 107,5 308 143,4 103 89,10 302 96,-1 407 154,10 600 125,-13 602 136,13 721 87,20 405 169,-7 310 105,16 100 76,3 400 114,-4 410 125,2'.match(/\d+ -?\d+,-?\d+/g);
  const types = Object.fromEntries(['600', '602'].map(s => [s, 'E2']).concat(['210', '204', '103', '100'].map(s => [s, 'F14'])));
  const others = Object.fromEntries(stand.map((t) => { const [side, f, r] = t.split(/[ ,]/); return [side, jet(types[side] ?? 'FA18', Number(f), Number(r), 180)]; }));
  const deck = deckWith({ ...others, 321: { ...jet('FA18', at.f, at.r, at.h), queue: 1, to: at } }, { setFor: 'RECOVERY' });
  let found = null;
  for (let s = 0; s < 30 && !found; s += 1) found = T.startDue(deck, USE, s * SEC) ?? unstick(deck, USE, s * SEC);
  assert.ok(found && gap(found.to, at) < 25, JSON.stringify(found));
});

test('a way found on one ship is not given on another with another deck', () => {
  const q = { from: { f: 0, r: 0, h: 0 }, to: { f: 60, r: 0, h: 0 }, type: 'FA18', towed: [], isShut: () => false }, short = { ...plan, hull: plan.hull.map(([f, r]) => [Math.min(f, 30), r]) };
  assert.ok(findOnce({ ...q, plan, others: [] }, 'two ships'));
  assert.equal(findOnce({ ...q, plan: short, others: [] }, 'two ships'), null);
});

test('to an elevator that comes back empty one sets off; not to one that brings a jet up, goes down, or has a spot kept for players', () => {
  const jets = { 100: jet('FA18', 60, 0, 180, { isBelow: true, queue: 1 }) }, place = (l, more = {}, setFor = 'BOTH') => L.liftFor(deckWith({ ...jets, ...more }, { lifts: lifts(l), setFor }), '100', { ...USE, isLandingAreaClosed: false });
  const no1 = placeAt(plan, plan.elevators['1'].places[0]), isOne = (p) => p !== null && gap(p, middleOf('1')) < 12;
  assert.ok(gap(no1, middleOf('1')) < 12);
  const away = { 2: 'GOING_DOWN', 3: 'GOING_DOWN', 4: 'GOING_DOWN' };
  assert.ok(isOne(place({ ...away, 1: 'GOING_UP' })) && isOne(place({ ...away, 1: 'AT_HANGAR' })));
  assert.equal(place({ ...away, 1: 'GOING_DOWN' }), null);
  assert.equal(place({ ...away, 1: 'AT_HANGAR' }, { 101: { ...jet('F14', 35, 34, -90), state: 'HANGAR', lift: '1' } }), null, 'one comes up with it');
  assert.ok(isOne(place({ ...away, 1: 'AT_HANGAR' }, { 101: { ...jet('F14', 35, 34, -90), state: 'HANGAR', lift: '1', isBelow: true } })), 'that one rolls off');
  assert.equal(place({ ...away, 1: 'GOING_DOWN', 2: 'GOING_UP' }), null, 'spots 5 and 6 are kept');
});

test('nobody is towed round in a circle, whoever rolls near', () => {
  let seed = 7, found = 0;
  const any = (from, to) => { seed = (seed * 16807) % 2147483647; return from + (to - from) * seed / 2147483647; };
  const place = () => ({ f: any(-120, 60), r: any(-18, 18), h: any(0, 360) });
  const turned = (leg) => Math.abs(leg.slice(1).reduce((sum, p, i) => sum + ((p.h - leg[i].h) % 360 + 540) % 360 - 180, 0));
  for (let n = 0; n < 150; n += 1) {
    const from = place(), to = place(), by = [place(), place()], towed = [{ legs: [Array.from({ length: 40 }, (_, i) => ({ f: by[0].f + i * 2, r: by[0].r, h: 0 }))], alongM: 0 }];
    const { legs } = W.plainWay({ plan, from, to, type: 'FA18', others: [], towed, isShut: () => false });
    if (!legs) continue;
    found += 1;
    for (const leg of legs) assert.ok(turned(leg) < 305, `${n}: ${turned(leg)} degrees round`);
  }
  assert.ok(found > 60, `${found} ways`);
});

test('what was not found is not looked for again while those in the way stand there, whoever else comes and goes; and is when one of them has left', () => {
  const plain = W.plainWay, box = [[0, 11], [0, -11], [19, 5], [19, -5], [-19, 5], [-19, -5]].map(([f, r], i) => ({ f, r, h: 0, type: 'F14', side: `b${i}` })), far = { f: 120, r: 0, h: 0, type: 'FA18', side: 'far' };
  const q = (others) => ({ plan, from: { f: 0, r: 0, h: 0 }, to: { f: 80, r: 0, h: 0 }, type: 'F14', towed: [], isShut: () => false, others });
  let asked = 0;
  W.plainWay = (...a) => { asked += 1; return plain(...a); };
  try {
    assert.equal(findOnce(q(box), 'tows-test'), null);
    assert.equal(asked, 1);
    assert.equal(findOnce(q([...box, far]), 'tows-test'), null);
    assert.equal(findOnce({ ...q([far, ...box]), isQuick: true }, 'tows-test'), null);
    assert.equal(asked, 1, 'known');
    findOnce(q(box.slice(0, 2)), 'tows-test');
    assert.equal(asked, 2);
  } finally { W.plainWay = plain; }
  let by = [];
  for (let n = 0; n < 12; n += 1) by = whoIsIn(q(box), 'tows-test', () => () => false, []) ?? by;
  assert.ok(by.length > 1 && by.every(o => o.side.startsWith('b')), `boxed in by several: ${JSON.stringify(by)}`);
});

test('one question looks at so many places and no more; asked again it gets farther', () => {
  const k = simulated(), use = USE;
  k.say('RESPOT RECOVERY');
  k.pass();
  const now = k.deck(), deck = { ...now, jets: Object.fromEntries(Object.entries(now.jets).map(([s, j]) => [s, j.state === 'TOWED' ? { ...j, state: 'HANGAR', at: null, to: null } : j])) }, effort = { left: 2000 };
  T.startDue(deck, use, 5000, effort);
  assert.ok(effort.left <= 0 && effort.left > -150_000, `${effort.left}`);
  let found = null, n = 0;
  for (; !found && n < 60; n += 1) found = T.startDue(deck, use, 5000, { left: 20_000 });
  assert.ok(found, 'in small steps it finds one too');
});

test('one boxed in by several that are parked: they make way one after the other', () => {
  const box = { 201: jet('F14', 0, 11, 0), 202: jet('F14', 0, -11, 0), 203: jet('F14', 20, 6, 0), 204: jet('F14', 20, -6, 0), 205: jet('F14', -20, 6, 0), 206: jet('F14', -20, -6, 0) };
  const deck = deckWith({ ...box, 721: jet('S3', 0, 0, 0, { queue: 1, to: { f: 100, r: 0, h: 0 }, isByHand: true }) }, { setFor: 'LAUNCH' });
  let moves = 0;
  for (let n = 0; n < 60 && !T.startOf(deck, '721', USE, 0); n += 1) {
    const found = unstick(deck, USE, 14_000);
    if (!found) continue;
    const [{ side, to }] = found.moves ?? [found];
    assert.notEqual(side, '721');
    Object.assign(deck.jets[side], to ? { at: to } : { state: 'HANGAR', at: null });
    moves += 1;
  }
  assert.ok(moves >= 1 && T.startOf(deck, '721', USE, 0), `${moves} made way`);
});

/** A deck of the facts alone: a tow takes its time and no more. */
function simulated(more = {}) {
  const k = shipKit({ files: [deckFile(more)] });
  k.lookups.deckUnits = () => ({ here: [], left: [] });
  k.jets = () => k.fact(SHIP, 'deckJets').values.jets;
  k.deck = () => deckOf(k.world(), SHIP, k.lookups);
  k.say = (text) => k.type(HANDLER, SHIP, text);
  k.pass = () => { for (let n = 0; n < 60; n += 1) { const [due] = [...shipInputs(k.world(), k.lookups, k.now()), ...deckInputs(k.world(), SHIP, k.lookups, k.now())]; if (!due) return; assert.equal(k.apply(due).refusal, undefined, JSON.stringify(due)); } assert.fail('no rest'); };
  k.sec = (n, isOver = () => false) => { for (let i = 0; i < n && !isOver(); i += 1) { k.at(k.now() + SEC); k.pass(); } };
  k.isDone = () => Object.values(k.jets()).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state));
  k.say('DECK HAND');
  k.pass();
  return k;
}

test('RESPOT for what the deck is set for already: HANDLER\'s own lets go of what he placed; AUTO\'s does not', () => {
  const k = simulated(), side = '405', far = { f: 100, r: 5, h: 90 };
  k.say(`TOW ${side} ${far.f}/${far.r}/${far.h}`);
  k.sec(300, k.isDone);
  assert.ok(k.jets()[side].isByHand && gap(k.jets()[side].at, far) < 1);
  assert.equal(k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'respot', args: { setFor: 'LAUNCH' } }).refusal, undefined);
  k.pass();
  assert.ok(k.jets()[side].isByHand && k.isDone(), 'it stays');
  assert.equal(k.say('RESPOT LAUNCH').refusal, undefined);
  k.pass();
  assert.equal(k.jets()[side].isByHand, false);
  k.sec(600, k.isDone);
  assert.ok(gap(k.jets()[side].at, far) > 50, 'back to the stern');
});

/** What HANDLER ordered on 2026-12-28 in the simulator until nothing moved any more; the last two are what he tried to get out of it with. */
const ORDERS = `
115 401 105/-9/-5|243 403 128/-8/-5|266 401 27/29/148|291 401 79/30/148|309 401 78/22/148|389 401 108/-2/-122|403 403 82/21/148|470 405 151/-1/-5|531 400 163/6/-5|1109 403 138/6/-131|1273 304 146/2/-5
1289 401 132/-8/148|1381 304 117/4/-5|1409 316 -67/15/-5|1413 308 -54/14/-5|1997 308 147/6/-90|2068 316 10/12/-5|2127 308 8/27/-90|2188 316 5/19/-5|2220 316 0/23/-5|2244 316 -3/25/-5|2270 316 0/33/-5
2312 316 6/19/-5|2336 308 -39/-14/-90|2395 210 -79/-12/-5|2818 721 13/-8/-5`.trim().split(/[\n|]/).map((line) => { const [at, side, to] = line.split(' '); return { at: Number(at), text: `TOW ${side} ${to}` }; });
const typed = (type, sides) => sides.split(' ').map((entry) => { const [side, downMin] = entry.split(':'); return { side, type, ...(downMin && { downMin: Number(downMin) }) }; });
const PROD_WING = [...typed('F14', '210 204 103 101 102 100'), ...typed('FA18', '403 314 308 302 321 407 316 405 310 400 410'), ...typed('E2', '600 602'), ...typed('S3', '721'), ...typed('H60', '612'),
  ...typed('FA18', '401 304'), ...typed('F14', '104:45'), ...typed('FA18', '312:75'), ...typed('F14', '107:110'), ...typed('FA18', '412:150')];

test('the orders of 2026-12-28: every tow HANDLER orders begins soon or says who is in the way, and RESPOT LAUNCH packs the deck again', () => {
  const k = simulated({ airWing: PROD_WING }), waits = new Map();
  const second = () => {
    k.sec(1);
    for (const [side, since] of waits) if (k.jets()[side].queue === null) waits.delete(side); else if (k.now() - since > 215 * SEC) { // as the panel asks: each second, and each time one more is tried
      const by = deckView(k.world(), SHIP, k.lookups, k.now()).noWay[side];
      assert.ok(k.now() - since < 240 * SEC || by?.length > 0, `${side} waits and nobody knows why, ${k.now() / SEC} s`);
    }
  };
  for (const { at, text } of ORDERS) {
    while (k.now() < at * SEC) second();
    if (!k.say(text).refusal) waits.set(text.split(' ')[1], k.now());
  }
  for (let s = 0; s < 120; s += 1) second();
  k.say('RESPOT LAUNCH');
  k.sec(3);
  k.sec(2400, k.isDone);
  assert.ok(k.isDone(), JSON.stringify(deckView(k.world(), SHIP, k.lookups, k.now()).noWay));
  const all = Object.values(k.jets()).filter(j => j.state === 'STANDING');
  assert.ok(all.length > 14 && all.every(j => !j.isByHand && rowsOf(plan, 'LAUNCH').some(row => gap(row, j.at) < 1.5)), JSON.stringify([all.length, all.filter(j => j.isByHand)]));
});

test('nearer than so much: the quick look says the same as the measured gap', () => {
  let seed = 3;
  const any = (from, to) => { seed = (seed * 16807) % 2147483647; return from + (to - from) * seed / 2147483647; }, types = ['E2', 'F14', 'S3', 'FA18', 'H60', 'S3_OPEN'];
  for (let n = 0; n < 5000; n += 1) {
    const a = { f: 0, r: 0, h: any(0, 360), type: types[n % 6] }, b = { f: any(-18, 18), r: any(-18, 18), h: any(0, 360), type: types[Math.floor(n / 6) % 6] }, m = any(0.1, 1.5);
    assert.equal(isNearer(a, b, m), gapOf(a, b) < m, JSON.stringify([a, b, m]));
  }
});
