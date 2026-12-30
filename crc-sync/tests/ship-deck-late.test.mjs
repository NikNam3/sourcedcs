/* The warnings for AIR PLAN: a window for which the deck will not be set in time (flight/ship/deck-late.js), and a tanker on deck that cannot take off
   (flight/ship/deck/to-catapult.js, flight-runtime/ships/tanker/on-deck.js). ADR 0233. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deckKit } from './helpers/deck-kit.mjs';
import { tankerKit, SHIP, MIN } from './helpers/tanker-kit.mjs';
import { cat } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { catapultTrouble, isCatapultClear } = require('../src/flight/ship/deck/to-catapult.js');
const { spots: SPOTS, keep } = require('../src/flight/ship/deck/plans/nimitz.js');
const SETS = ['LAUNCH', 'BOTH']; // for a recovery the bow is full

const LAUNCH = { kind: 'LAUNCH', state: 'PLANNED' };
const HANDLER = 'CV_HANDLER';
const plan = (k, kind, inMin, more = {}) => { k.bridge('airPlan', 'add', { kind, startAt: k.t.now + inMin * MIN, minutes: 20, ...more }); return k.fact('airPlan').values.windows.at(-1).id; };

test('a recovery sooner than the deck can be cleared: said at once with the time it is ready, kept up to date while the tows run, gone when they are done', async () => {
  const k = deckKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  assert.deepEqual(k.view().late, []);
  const window = plan(k, 'RECOVERY', 3), { minutes, late } = k.view();
  assert.equal(k.standing().length, 18, 'nothing has begun to move');
  assert.equal(late.length, 1);
  assert.equal(late[0].window, window);
  assert.ok(late[0].readyAt - k.t.now >= (minutes.RECOVERY - 1) * MIN && late[0].readyAt - k.t.now <= (minutes.RECOVERY + 1) * MIN);
  assert.equal(late[0].readyAt % MIN, 0);
  await k.min(4);
  assert.ok(k.view().late[0].readyAt > late[0].readyAt, 'nobody has ordered it: it is ready later and later');
  k.type(HANDLER, SHIP, 'RESPOT RECOVERY');
  await k.min(3);
  const under = k.view();
  assert.ok(Math.abs(under.late[0].readyAt - k.t.now - under.minutesLeft * MIN) <= MIN);
  for (let n = 0; n < 30 && k.view().minutesLeft > 0; n += 1) await k.min(1);
  assert.deepEqual(k.view().late, []);
});

test('time enough: no warning; the window after the next one is measured from the end of that', async () => {
  const k = deckKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  plan(k, 'LAUNCH', 40);
  const recovery = plan(k, 'RECOVERY', 100);
  assert.deepEqual(k.view().late, []);
  k.bridge('airPlan', 'change', { window: recovery, startAt: k.t.now + 66 * MIN });
  const [late] = k.view().late, launch = k.fact('airPlan').values.windows[0];
  assert.equal(late.window, recovery);
  assert.ok(late.readyAt > launch.startAt + launch.minutes * MIN + 5 * MIN);
});

test('from every spot kept for players it finds a way to a catapult, however the deck is set; shut in by cold jets it finds none', async () => {
  const k = deckKit().start(), trouble = (more) => { const l = k.lookupsFor(), world = k.store.world(); return catapultTrouble(world, SHIP, { ...l, ...more }, 9001, { ...LAUNCH, kind: k.values().setFor }); };
  const settle = (more) => { let is; for (let n = 0; n < 6; n += 1) is = trouble(more); return is; };
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  for (const set of SETS) {
    if (set !== 'LAUNCH') { k.type(HANDLER, SHIP, `RESPOT ${set}`); await k.min(22); }
    const here = (no) => ({ deckUnits: (ship) => ({ ...k.lookupsFor().deckUnits(ship), here: [{ unit: 9001, type: 'S-3B Tanker', f: SPOTS[no][0], r: SPOTS[no][1], h: SPOTS[no][2] }] }) });
    const free = keep[set].map(String).filter(no => Object.values(k.values().jets).every(j => j.state !== 'STANDING' || Math.hypot(j.at.f - SPOTS[no][0], j.at.r - SPOTS[no][1]) > 9)); // DCS takes the lowest free one: those kept
    assert.equal(free.length, keep[set].length);
    for (const no of free) assert.equal(settle(here(no)), null, `${set} spot ${no}`);
  }
  const now = { ...LAUNCH, kind: k.values().setFor };
  const [f, r, h] = SPOTS[5], jets = Object.fromEntries([[f - 12, r], [f - 9, r - 14], [f, r - 17], [f + 9, r - 14], [f + 12, r]].map(([a, b], i) => [`9${i}`, { type: 'F14', state: 'STANDING', at: { f: a, r: b, h: 0 }, to: null, queue: null }]));
  const world = structuredClone(k.store.world());
  world.places[SHIP].facts.deckJets.values.jets = jets;
  const shut = { ...k.lookupsFor(), deckUnits: () => ({ here: [{ unit: 9001, type: 'S-3B Tanker', f, r, h }] }) };
  const said = Array.from({ length: 5 }, () => catapultTrouble(world, SHIP, shut, 9001, now));
  assert.deepEqual(said, [null, 'NO_WAY', 'NO_WAY', 'NO_WAY', 'NO_WAY'], 'looked for with one call, said with the next');
  jets['95'] = { type: 'FA18', state: 'STANDING', at: { f: 100, r: 14, h: 0 }, to: null, queue: null };
  jets['96'] = { ...jets['95'], at: { f: 100, r: -4, h: 0 } };
  jets['97'] = { ...jets['95'], at: { f: 0, r: -23, h: 0 } };
  jets['98'] = { ...jets['95'], at: { f: 0, r: -33, h: 0 } };
  assert.equal(catapultTrouble(world, SHIP, shut, 9001, now), 'NO_CATAPULT');
});

test('a tanker that stands on deck and has no launch left before its recovery is said to be missing, and is not while there is one', async () => {
  const k = tankerKit().start(), missing = () => k.tankers.viewOf(SHIP).missing;
  await k.min(1);
  const launch = k.plan('LAUNCH', 25), recovery = k.plan('RECOVERY', 80);
  await k.min(3);
  assert.equal(k.its().facts.launch.state, 'LISTED');
  assert.deepEqual(missing(), []);
  k.bridge('airPlan', 'cancel', { window: launch });
  await k.sec(3);
  assert.ok(k.tk(), 'it stays on deck');
  assert.deepEqual(missing(), [{ window: recovery, why: 'NO_LAUNCH' }]);
  k.plan('LAUNCH', 30);
  await k.sec(3);
  assert.deepEqual(missing(), []);
});

test('jets are parked on both catapults that launch while others land: said while the window is planned and while it runs, and not when the one DCS sends it to is clear', async () => {
  const k = tankerKit({ deckPlan: {}, stands: SPOTS[5].slice(0, 2) }).start(), missing = () => k.tankers.viewOf(SHIP).missing;
  await k.min(1);
  k.type('CV_HANDLER', SHIP, 'DECK HAND');
  k.type('CV_HANDLER', SHIP, 'RESPOT BOTH');
  await k.min(22);
  const both = k.plan('BOTH', 25);
  await k.min(3);
  assert.deepEqual([k.its().facts.launch.state, missing()], ['LISTED', []]);
  const jets = Object.entries(k.fact('deckJets').values.jets).filter(([, j]) => j.state === 'STANDING').slice(0, 2).map(([side]) => side);
  k.type('CV_HANDLER', SHIP, `TOW ${jets[0]} BS1`); // on the track of catapult 1
  k.type('CV_HANDLER', SHIP, `TOW ${jets[1]} BP4`); // and of 2
  await k.min(12);
  assert.deepEqual(missing(), [{ window: both, why: 'NO_CATAPULT' }]);
  await k.until(() => k.window(both).state === 'OPEN');
  await k.sec(3);
  assert.deepEqual(missing(), [{ window: both, why: 'NO_CATAPULT' }]);
  k.type('CV_HANDLER', SHIP, `AWAY ${jets[0]}`);
  await k.min(8);
  assert.deepEqual(missing(), []);
});

test('the tanker is not started while a jet stands in the area of the catapult DCS sends it to from its spot', async () => {
  const k = tankerKit({ deckPlan: {}, stands: SPOTS[5].slice(0, 2) }).start(), handler = (text) => k.type('CV_HANDLER', SHIP, text);
  await k.min(1);
  handler('DECK HAND');
  const launch = k.plan('LAUNCH', 25), recovery = k.plan('RECOVERY', 80);
  await k.min(3);
  handler('TOW 405 F1'); // beside catapult 1, under the wing of what is launched there
  await k.min(12);
  assert.deepEqual([k.fact('deckJets').values.jets['405'].state, k.fact('deckJets').values.jets['405'].at.f], ['STANDING', 66]);
  await k.until(() => k.window(launch).state === 'OPEN' && k.ships.motionOf(SHIP)?.state === 'STEADY');
  assert.throws(() => k.launchOn(), /CATAPULT_BLOCKED/); // nor does PRIFLY open it
  await k.min(2);
  const world = () => k.store.world(), clear = (unit) => isCatapultClear(world(), SHIP, k.lookupsFor(), unit);
  assert.equal(clear(k.its().unit), false);
  assert.equal(k.asked('start'), 0);
  assert.deepEqual(k.tankers.viewOf(SHIP).missing, [{ window: recovery, why: 'NO_CATAPULT' }]);
  handler('AWAY 405');
  await k.min(1);
  k.launchOn();
  await k.min(1);
  assert.equal(clear(k.its().unit), true);
  assert.equal(k.asked('start'), 1);
  assert.deepEqual(k.tankers.viewOf(SHIP).missing, []);
});

test('it is put on a spot from which DCS sends it to a catapult that is free; PRIFLY opens another: it is put on one for that, engines off, and goes', async () => {
  const k = tankerKit({ deckPlan: {}, stands: [5, 6, 7, 8].map(no => SPOTS[no].slice(0, 2)) }).start(), handler = (text) => k.type('CV_HANDLER', SHIP, text);
  const spot = () => { const at = k.lookupsFor().deckUnits(SHIP).here.find(u => u.unit === k.its()?.unit); return at ? Number(Object.keys(SPOTS).find(no => Math.hypot(SPOTS[no][0] - at.f, SPOTS[no][1] - at.r) < 5)) : null; };
  await k.min(1);
  handler('DECK HAND');
  const launch = k.plan('LAUNCH', 25);
  k.plan('RECOVERY', 80);
  await k.min(20);
  assert.equal(spot(), 5);
  await k.until(() => k.window(launch).state === 'OPEN' && k.ships.motionOf(SHIP)?.state === 'STEADY');
  assert.equal(k.asked('spawn'), 1);
  k.as('CV_PRIFLY', cat(2), 'catapult', 'launch');
  await k.min(1);
  assert.deepEqual([spot(), k.asked('spawn'), k.asked('start')], [6, 2, 1]);
  k.as('CV_PRIFLY', cat(2), 'catapult', 'secure');
  k.launchOn();
  await k.min(1);
  assert.equal(k.asked('spawn'), 2, 'one with its engines on stays');
});
