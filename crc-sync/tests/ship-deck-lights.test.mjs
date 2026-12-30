// Her deck lights as the Air Boss set them, told to DCS (src/flight-runtime/ships/deck-lights.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDeckLights } = require('../src/flight-runtime/ships/deck-lights.js');
const { REGISTRY } = require('../src/flight/record-shape.js');
const grammar = require('../src/flight/grammar/deck-lights.js');
const SHIP = 'CVN72';

function kit() {
  const k = { now: 0, state: 'AUTO', name: 'Her "1"', ids: 0, said: [], takes: true, trackStore: { clears: 0 } };
  k.lights = createDeckLights({ directory: { shipIds: () => [SHIP] }, ships: { unitNameOf: () => k.name }, trackStore: k.trackStore, wallClock: { now: () => k.now },
    store: { world: () => ({ places: { [SHIP]: { facts: { deckLights: { state: k.state } } } } }) }, log: { warn() {} },
    orders: { ask(label, lua, done) { k.ids += 1; done(true, { ok: true, id: 70 + k.ids }); return true; } } });
  k.lights.useEval(async (lua) => { k.said.push(/mode\((\d+), (-?\d)\)/.exec(lua).slice(1).map(Number)); return { ok: k.takes }; });
  k.sec = async (n) => { for (let i = 0; i < n; i += 1) { k.now += 1000; k.lights.tick(); await new Promise(setImmediate); } };
  return k;
}

test('what is set is said once, and what is set next', async () => {
  const k = kit();
  await k.sec(5);
  k.state = 'LAUNCH';
  await k.sec(5);
  k.state = 'OFF';
  await k.sec(30);
  assert.deepEqual(k.said, [[71, -1], [71, 1], [71, -2]]);
});

test('not taken: again after ten seconds, not every second', async () => {
  const k = kit();
  k.takes = false;
  await k.sec(15);
  assert.equal(k.said.length, 2);
  k.takes = true;
  await k.sec(30);
  assert.equal(k.said.length, 3);
});

test('after a mission load she is told again, by her new id; without a ship nothing is said', async () => {
  const k = kit();
  k.state = 'RECOVERY';
  await k.sec(3);
  k.trackStore.clears = 1;
  await k.sec(3);
  assert.deepEqual(k.said, [[71, 2], [72, 2]]);
  k.name = null;
  k.state = 'NAV';
  await k.sec(20);
  assert.equal(k.said.length, 2);
});

test('the word, and the fact it moves', () => {
  assert.deepEqual(grammar.parse(['LIGHTS', 'LAUNCH'], {}), { kind: 'launch', args: {} });
  assert.equal(grammar.parse(['LIGHTS', 'GREEN'], {}).refusal, 'BAD_ARGS');
  const { transitions } = REGISTRY.place.deckLights;
  assert.equal(transitions.launch({ state: 'AUTO', values: {} }, {}, {}).state, 'LAUNCH');
  assert.equal(transitions.launch({ state: 'LAUNCH', values: {} }, {}, {}).refusal, 'BAD_TRANSITION');
});
