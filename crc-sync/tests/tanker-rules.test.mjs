// The tanker pilot's rules one by one, where in flight one covers for the other (src/flight-runtime/ships/tanker/hose.js, on-deck.js, index.js; ADR 0225).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tankerKit } from './helpers/tanker-kit.mjs';

const require = createRequire(import.meta.url);
const { createHose } = require('../src/flight-runtime/ships/tanker/hose.js');
const { deckPlan } = require('../src/flight-runtime/ships/tanker/on-deck.js');

const NM = 1 / 60;
const track = (id, northNm) => ({ id, lat: 34 + northNm * NM, lon: 33, alt: 760 });
const facts = { tanker: { state: 'NONE', values: { window: null } } };
const flight = (id, unit) => ({ id, life: { state: 'ACTIVE' }, bindings: { track: String(unit) }, facts: {} });
const world = (state) => ({
  flights: { f1: flight('f1', 1), f2: flight('f2', 2) },
  shipAircraft: { t: { id: 't', unit: 1, flightId: 'f1', life: { state: 'ACTIVE' }, facts }, j: { id: 'j', unit: 2, flightId: 'f2', life: { state: 'ACTIVE' }, facts } },
  relations: { r: { id: 'r', kind: 'tanking', state, values: {}, parties: [{ role: 'tanker', flightId: 'f1' }, { role: 'receiver', flightId: 'f2' }] } },
});
const member = (w) => ({ slot: { name: 'a', hose: new Map(), fuel: null }, track: track(1, 0), aircraft: w.shipAircraft.t });

test('no order for the tanker: the records say somebody takes fuel, or one sent to it is about to', () => {
  const busy = (state, jetNm) => { const w = world(state); return createHose({ sender: {}, store: { world: () => w } }).isBusy(member(w), jetNm === null ? [] : [track(2, jetNm)], w); };
  assert.equal(busy('RECEIVING', 0.4), true);
  assert.equal(busy('RECEIVING', null), true, 'the jet is out of the picture for a moment');
  assert.equal(busy('SENT', 0.1), true);
  assert.equal(busy('SENT', 0.3), false);
  assert.equal(busy('SENT', null), false);
});

test('what it gave is told from a fuel reading after the end, not from the last one before', () => {
  const w = world('RECEIVING');
  const sent = [];
  const hose = createHose({ sender: { send: (i) => sent.push(i) }, store: { world: () => w } });
  const m = member(w);
  const tick = (now) => hose.tick({ members: [m], tracks: [track(2, 0)], world: w, now });
  m.slot.fuel = { at: 0, lb: 14_000 };
  hose.refuel({ unit: 2, isOn: true });
  tick(0);
  hose.refuel({ unit: 2, isOn: false });
  tick(60_000);
  assert.deepEqual(sent.filter(i => i.kind === 'off'), []);
  m.slot.fuel = { at: 61_000, lb: 12_000 };
  tick(62_000);
  const [off] = sent.filter(i => i.kind === 'off');
  assert.ok(off.args.gaveLb >= 1900 && off.args.gaveLb <= 2000, JSON.stringify(off));
});

test('no second one on its place while the record of the one that vanished still stands', () => {
  const w = { flights: {}, relations: {}, places: { S: { facts: { airPlan: { values: { windows: [
    { id: 'W1', kind: 'LAUNCH', state: 'PLANNED', startAt: 1000, minutes: 15, tankers: 0 }, { id: 'W2', kind: 'RECOVERY', state: 'PLANNED', startAt: 9000, minutes: 15, tankers: 1 }] } } } } }, shipAircraft: {} };
  const crew = (aircraft) => [{ slot: { asked: null, notBefore: 0, why: null }, track: null, aircraft, isUp: false, isAboard: false }];
  const put = (aircraft) => deckPlan({ world: w, ship: 'S', crew: crew(aircraft), spentFor: () => 0, now: { mission: 0, wall: 0 } }).put.length;
  assert.equal(put(null), 1);
  assert.equal(put({ facts: { tanker: { state: 'UNCHECKED', values: { window: 'W9' } } } }), 0);
});

test('after a start it looks who is there before it puts one on deck; the first minute in the air is DCS\'s', async () => {
  const k = tankerKit().start();
  const launch = k.plan('LAUNCH', 25);
  k.plan('RECOVERY', 60, { tankers: 1 });
  await k.sec(15);
  assert.equal(k.asked('spawn'), 0);
  await k.sec(15);
  assert.equal(k.asked('spawn'), 1);
  await k.until(() => k.window(launch).state === 'OPEN');
  k.launchOn();
  await k.until(() => k.its()?.facts.launch.state === 'LAUNCHED');
  await k.sec(50);
  assert.equal(k.asked('route'), 0);
  await k.sec(20);
  assert.equal(k.asked('route'), 1);
});
