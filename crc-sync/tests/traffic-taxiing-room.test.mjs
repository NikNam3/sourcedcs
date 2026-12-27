// How far out the next landing aircraft must be before one goes onto the runway by itself (docs/adr/0221): more when it taxis back along it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fs = require('node:fs');
const { createDirectory } = require('../src/facility/directory.js');
const { loadNetworks } = require('../src/ground/network.js');
const { createMover } = require('../src/ground/mover.js');
const { createTaxiing } = require('../src/traffic/taxiing.js');
const { base } = require('../src/flight/facts/surface-values.js');

const directory = createDirectory([{ config: JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-incirlik.json', import.meta.url), 'utf8')) }]);
const networks = loadNetworks({ directory });
const spot = networks.of('LTAG').spots.find(s => s.id === 5);

/** The miles asked for before it goes onto the runway, on its way over `via`. */
function roomFor(via) {
  const asked = [];
  const wallClock = { now: () => 0 };
  const log = { warn: assert.fail };
  const hook = { isUp: () => true, drive() {}, forget() {}, of: () => null };
  const runway = { onTheGround: () => [], isFree: (_end, _own, nm) => { asked.push(nm); return false; } };
  const dcs = { order: (_id, _what, _lua, done) => { done(true, { id: 7 }); return true; } };
  const taxiing = createTaxiing({ networks, parking: { isRight: () => true }, hook, mover: createMover({ networks, hook, wallClock, log }), dcs, runway, directory, whoWorks: () => 'NOBODY',
    world: () => ({ flights: {}, places: {} }), sizeOf: () => ({ lengthM: 15, spanM: 10 }), takeoffEnds: { refused: () => [], refuses() {}, clear() {} }, wallClock, log });
  const ac = { id: 'f1', dcsType: 'F-16C_50', lat: spot.lat, lon: spot.lon, hdg: 0, groundKt: 0, ground: { field: 'LTAG', spot: 5, isIn: false } };
  const facts = { clearance: { state: 'CLEARED' }, surface: { state: 'TAXIING', values: base({ taxiRoute: via, holdShort: ['LTAG/05'] }) } };
  for (let i = 0; i < 4; i += 1) taxiing.look(ac, facts);
  return asked.at(-1);
}

test('to the end of the runway: 8 NM', () => assert.equal(roomFor(null), 8));

test('back along the runway first: the time that takes is added', () => {
  const nm = roomFor(['A', 'N', 'C']);
  assert.ok(nm > 11 && nm < 15, String(nm));
});
