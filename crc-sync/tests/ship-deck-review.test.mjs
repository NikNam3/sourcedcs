/* What the review of the flight deck found (2026-12-27; ADR 0227, "After the review"): each of these went wrong before. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';
import { deckKit, HORNET } from './helpers/deck-kit.mjs';

const require = createRequire(import.meta.url);
const { dueAtShips } = require('../src/flight/ship/now-due.js');
const { deckOf, inLandingArea, onCatapult } = require('../src/flight/ship/deck/room.js');
const { gap } = require('../src/flight/ship/deck/geometry.js');
const W = require('../src/flight/ship/deck/way.js');
const { checkShips } = require('../src/facility/schema-ships.js');

const HANDLER = 'CV_HANDLER', PRIFLY = 'CV_PRIFLY', BRIDGE = 'CV_BRIDGE', SEC = 1000, MIN = 60 * SEC;
const hornet = (unit, f, r, h = 0) => ({ unit, type: HORNET, f, r, h });

/** Facts only; the clock runs in steps of a second, `units` are the players DCS shows. */
function deck({ file = deckFile(), hand = false, units = [] } = {}) {
  const k = shipKit({ files: [file] });
  k.units = { here: units, left: [] };
  k.lookups.deckUnits = () => k.units;
  k.values = () => k.fact(SHIP, 'deckJets').values;
  k.cold = (side) => k.values().jets[side];
  k.deck = () => deckOf(k.world(), SHIP, k.lookups);
  k.say = (text, hat = HANDLER) => { const out = k.type(hat, SHIP, text); assert.equal(out.refusal, undefined, `${text}: ${out.refusal} ${out.detail ?? ''}`); return out; };
  k.pass = () => { const tried = new Set(); for (let n = 0; n < 200; n++) { const due = dueAtShips(k.world(), k.lookups, k.now()).find(d => !tried.has(JSON.stringify(d))); if (!due) return; tried.add(JSON.stringify(due)); k.apply(due); } };
  k.run = (minutes, each = () => {}) => { const end = k.now() + minutes * MIN; while (k.now() < end) { k.at(k.now() + SEC); each(); k.pass(); } return k; };
  k.clear = (...keep) => { for (const [side, j] of Object.entries(k.values().jets)) if (j.state === 'STANDING' && !keep.includes(side)) k.say(`AWAY ${side}`); };
  if (hand) k.say('DECK HAND');
  k.pass();
  return k;
}

test('a pilot who quits in the landing area or on a catapult leaves no jet there', () => {
  for (const at of [{ f: -60, r: -8, h: 0 }, { f: 60, r: 18, h: 0 }, { f: -37.4, r: -20.2, h: 0 }]) {
    const k = deck({ units: [hornet(71, at.f, at.r)] });
    const [side] = Object.entries(k.values().jets).find(([, j]) => j.unit === 71);
    k.units = { here: [], left: [{ unit: 71, at, isLanded: true }] };
    const before = inLandingArea(k.deck());
    k.pass();
    assert.equal(k.cold(side).state, 'HANGAR');
    assert.deepEqual(inLandingArea(k.deck()), before, 'only those packed at the stern');
    assert.deepEqual([1, 2, 3, 4].flatMap(n => onCatapult(k.deck(), n).blocked), []);
  }
});

test('AUTO leaves what HANDLER said: the deck set for something else, until the plan wants another; a jet he put somewhere', () => {
  const k = deck();
  k.say('WIN LAUNCH 0130', BRIDGE);
  k.say('RESPOT RECOVERY');
  k.run(12);
  assert.deepEqual([k.values().setFor, k.values().insteadOf], ['RECOVERY', 'LAUNCH']);
  k.say('WIN BOTH 0100', BRIDGE);
  k.run(1);
  assert.deepEqual([k.values().setFor, k.values().insteadOf], ['BOTH', null], 'another window comes first now');

  const m = deck();
  m.say('WIN LAUNCH 0130', BRIDGE);
  m.say('TOW 405 BS1');
  m.run(10);
  assert.deepEqual([m.cold('405').state, m.cold('405').at.f, m.cold('405').isByHand], ['STANDING', 148.3, true]);
  m.say('RESPOT RECOVERY');
  m.run(0.1);
  const waits = Object.keys(m.values().jets).find(s => m.cold(s).queue !== null && m.cold(s).state === 'STANDING');
  m.say(`TOWSTOP ${waits}`);
  assert.deepEqual([m.cold(waits).state, m.cold(waits).queue], ['STANDING', null]);
  m.run(1);
  assert.equal(m.cold('405').isByHand, false, 'the deck is set for something else');
});

test('AUTO sets the deck for something else round a jet HANDLER parked in the way; only his own RESPOT lets go of it', () => {
  const k = deck();
  k.say('TOW 405 100/4/90');
  k.run(6);
  const { at } = k.cold('405');
  assert.deepEqual([k.cold('405').state, k.cold('405').isByHand], ['STANDING', true]);
  k.say('WIN RECOVERY 0040', BRIDGE);
  k.run(20);
  assert.equal(k.values().setFor, 'RECOVERY');
  assert.deepEqual([k.cold('405').at, k.cold('405').isByHand], [at, true]);
  assert.deepEqual(inLandingArea(k.deck()), []);
  k.say('RESPOT LAUNCH');
  assert.equal(k.cold('405').isByHand, false);
});

test('a tow below that is turned away by a player on the elevator goes on when he has left', () => {
  const k = deck({ hand: true });
  k.clear('403');
  k.say('LOWER 403');
  k.run(0.1);
  const { to } = k.cold('403');
  k.units = { here: [hornet(71, to.f, to.r)], left: [] };
  k.run(8, () => { if (k.cold('403').state === 'STANDING') k.units = { here: [], left: [{ unit: 71, at: null, isLanded: false }] }; });
  assert.equal(k.cold('403').state, 'HANGAR');
});

test('none is parked beside one that waits to go below: the elevator could never go', () => {
  const k = deck({ hand: true });
  k.clear('403', '204');
  k.units = { here: [hornet(71, 23, 34, -90)], left: [] };
  k.say('LOWER 403');
  k.run(0.1);
  const { to } = k.cold('403'), beside = { 35: 12, '-90': 10, '-11': 6, '-96': 8 }[to.f];
  assert.equal(k.type(HANDLER, SHIP, `TOW 204 ${beside}`).refusal, 'NO_ROOM_ON_DECK');
  k.say('TOW 204 BS1');
  k.run(8);
  assert.equal(k.cold('403').state, 'HANGAR');
});

test('a tow never waits for ever for a place, and a jet that is stopped touches no other', () => {
  const k = deck({ hand: true }), stopped = new Set();
  k.say('RESPOT RECOVERY');
  k.run(20, () => {
    for (const [side, j] of Object.entries(k.values().jets)) {
      if (j.state !== 'TOWED' || stopped.size >= 4 || k.now() - j.since < 25 * SEC) continue;
      k.say(`TOWSTOP ${side}`);
      stopped.add(side);
      const now = Object.entries(k.values().jets).filter(([s, q]) => s !== side && q.state === 'STANDING').map(([, q]) => q.at);
      assert.ok(now.every(p => gap(p, k.cold(side).at) >= 9.5), side);
    }
  });
  assert.equal(stopped.size, 4);
  const waiting = () => Object.values(k.values().jets).filter(j => j.state === 'TOWED' || j.queue !== null);
  if (waiting().length) for (const side of stopped) k.say(`AWAY ${side}`); // the four across the deck may shut a way to the bow: then it goes on when they are gone
  k.run(12, () => !waiting().length);
  assert.deepEqual(waiting(), []);
});

test('a jet stopped where another is towed to: the other takes another place', () => {
  const k = deck({ hand: true });
  k.say('TOW 405 BS1');
  k.run(0.3);
  k.say('TOW 407 60/0/0');
  let isStopped = false;
  k.run(10, () => {
    const j = k.cold('405');
    if (isStopped || j.state !== 'TOWED') return;
    const { f } = W.along(j.way, W.alongAfter(j.way, k.now() - j.since));
    if (f > 55 && f < 65) { k.apply({ source: 'controller', hat: HANDLER, subjectId: SHIP, fact: 'deckJets', kind: 'stop', args: { side: '405' } }); isStopped = true; }
  });
  assert.ok(isStopped);
  assert.equal(k.cold('407').state, 'STANDING');
  assert.ok(gap(k.cold('407').at, k.cold('405').at) >= 9.5);
});

test('no cold jet is put on a player: when the wing begins, and when an elevator comes up', () => {
  const there = [hornet(71, -141.2, 24.2, -35), hornet(72, -129.2, 26.2, -52)];
  const k = deck({ units: there });
  for (const u of there) for (const j of Object.values(k.values().jets)) assert.ok(!j.at || gap(j.at, u) >= 9.5);
  const m = deck({ hand: true });
  m.clear();
  m.say('RAISE 612');
  for (let i = 0; i < 240 && m.cold('612').state !== 'RIDING'; i += 1) m.run(1 / 60);
  assert.equal(m.cold('612').state, 'RIDING');
  const { at } = m.cold('612');
  m.units = { here: [hornet(90, at.f, at.r)], left: [] };
  m.run(2);
  assert.equal(m.cold('612').state, 'HANGAR');
});

test('during a launch the deck is set for the recovery once, when the first are off and nobody is left', () => {
  const k = deck(), seen = [];
  k.say('WIN LAUNCH 0010', BRIDGE);
  k.say('WIN RECOVERY 0100', BRIDGE);
  const watch = () => { if (seen.at(-1) !== k.values().setFor) seen.push(k.values().setFor); };
  k.run(12, watch);
  assert.deepEqual(seen, ['LAUNCH'], 'nobody has come yet');
  for (let i = 0; i < 3; i++) {
    const id = k.jet({ side: String(500 + i), unit: 71 + i, type: HORNET });
    k.units = { here: [hornet(71 + i, -11, 34, -90)], left: [] };
    k.run(2, watch);
    k.units = { here: [], left: [] };
    k.apply({ source: 'world', subjectId: id, fact: 'launch', kind: 'off', args: {} });
    k.run(1.5, watch);
  }
  assert.deepEqual(seen, ['LAUNCH', 'RECOVERY']);
});

test('a file whose ship has a catapult the plan does not know is refused', () => {
  const file = deckFile();
  file.ships[SHIP].deck.catapults['5'] = { clearOfLandingArea: false };
  assert.match(checkShips(file), /deckPlan\.plan: NIMITZ has no catapult 5/);
});

test('a jet that is DOWN gets no catapult until its pilot is ready; one taken off the list stays off', async () => {
  const k = deckKit().start();
  await k.sec(20);
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: k.t.now + MIN, minutes: 30, event: 4 });
  k.pilots.set(71, [-11, 34]);
  await k.min(18);
  const { id } = k.recordOf(71), launch = () => k.recordOf(71).facts.launch;
  assert.ok(launch().values.told);
  k.type(HANDLER, id, 'DOWN');
  await k.sec(10);
  assert.deepEqual([launch().values.catapult, launch().values.told, launch().values.byHand], [null, false, 'DOWN']);
  assert.equal(k.view().proposed[id], undefined);
  k.type(PRIFLY, id, 'UP');
  await k.sec(5);
  assert.ok(launch().values.told);
  k.type(HANDLER, id, 'X LIST');
  await k.sec(10);
  assert.equal(launch().state, 'NONE');
  k.type(HANDLER, id, 'LIST');
  await k.sec(5);
  assert.ok(launch().values.told);
  // Nobody gave him a side number: he is named by his record.
  k.pilots.set(71, [60, 18]);
  await k.sec(5);
  assert.equal(k.view().catapults[1].by, k.recordOf(71).side ?? id);
});

test('an elevator that was called down, or may have been, is called up until DCS says yes', async () => {
  for (const cut of [(k, is) => { k.up.link = is; }, (k, is) => { k.up.answers = is; }]) {
    const k = deckKit().start();
    k.type(HANDLER, SHIP, 'DECK HAND');
    await k.sec(15);
    for (const side of k.standing().filter(s => s !== '403')) k.type(HANDLER, SHIP, `AWAY ${side}`);
    k.type(HANDLER, SHIP, 'LOWER 403');
    for (let n = 0; n < 300 && !k.deck.lifts.length; n++) await k.sec(1);
    cut(k, false);
    await k.sec(60);
    cut(k, true);
    await k.min(3);
    assert.deepEqual(k.deck.lifts.map(l => l[1]), [true, false]);
  }
});

test('an object DCS does not know keeps no other waiting, and is asked for less and less', async () => {
  const k = deckKit();
  k.deck.bad = new Set(['E-2C', 'S-3B']);
  k.start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.min(4);
  const refused = Object.keys(k.values().jets).filter(s => ['E2', 'S3'].includes(k.side(s).type));
  assert.deepEqual(k.names(), k.standing().filter(s => !refused.includes(s)));
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  await k.min(5);
  assert.ok(k.names().includes('403'));
  const before = k.deck.orders.length;
  await k.min(30);
  assert.ok(k.deck.orders.length - before < 30, String(k.deck.orders.length - before));
  assert.equal(WING.length, Object.keys(k.values().jets).length);
});

test('the deck given to AUTO: what HANDLER held by hand is moved where it is in the way again', () => {
  const k = deck();
  k.say('DECK HAND');
  k.say('TOW 405 100/4/90');
  k.run(6);
  assert.equal(k.cold('405').isByHand, true);
  k.say('DECK AUTO');
  assert.equal(k.cold('405').isByHand, false);
});
