import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// A crc-sync started before the SOT reads theaters and airfields again on the next OK sim.time answer
// (app/sim-wiring.js), and stops asking once both are a fresh OK. A bounded read, not a subscription.
const { createSimWiring } = createRequire(import.meta.url)('../src/app/sim-wiring.js');

const NONE = { state: 'NONE', reason: 'UNREACHABLE' };
const OK = { state: 'OK', asOf: 't1', value: [] };

function wiring(references) {
  const sot = { async get(domain, item) { assert.equal(`${domain}.${item}`, 'sim.time'); return { state: 'OK', asOf: 't1', value: {} }; } };
  return createSimWiring({
    env: {},
    sot,
    pollClock: true,
    followSession: false,
    missionClock: { apply() {}, theater: 'Syria' },
    missionPicture: { noteTheater() {} },
    missionSession: { apply() {} },
    wsHub: { broadcastGameTime() {}, broadcastTheater() {} },
    theaterContext: { noteClock: () => false },
    collections: { start() {}, stop() {}, references },
  });
}

const tick = () => new Promise((r) => setImmediate(r));

test('an OK sim.time answer reads the references again while one is not a fresh OK, and not after', async () => {
  let answer = { theaters: NONE, airfields: NONE };
  let refreshes = 0;
  const references = {
    theaters: () => answer.theaters,
    airfields: () => answer.airfields,
    refresh: async () => { refreshes++; answer = { theaters: OK, airfields: OK }; },
  };
  const w = wiring(references);
  w.start(); await tick(); await tick(); w.stop();
  assert.equal(refreshes, 1);
  w.start(); await tick(); await tick(); w.stop();
  assert.equal(refreshes, 1, 'both OK: no further read');
});

test('an old OK answer counts as not fresh; one read at a time', async () => {
  const answer = { theaters: { ...OK, old: true }, airfields: OK };
  let refreshes = 0;
  let release;
  const references = {
    theaters: () => answer.theaters,
    airfields: () => answer.airfields,
    refresh: () => { refreshes++; return new Promise((r) => { release = r; }); },
  };
  const w = wiring(references);
  w.start(); await tick(); await tick(); w.stop();
  w.start(); await tick(); await tick(); w.stop();
  assert.equal(refreshes, 1, 'the first read still runs');
  release(); await tick();
  w.start(); await tick(); await tick(); w.stop();
  assert.equal(refreshes, 2);
});
