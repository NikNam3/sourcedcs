// What the DCS side says of a way counts for that way only (src/ground/mover.js, docs/adr/0221).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const fs = require('node:fs');
const { createDirectory } = require('../src/facility/directory.js');
const { loadNetworks } = require('../src/ground/network.js');
const { createMover } = require('../src/ground/mover.js');

const directory = createDirectory([{ config: JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-incirlik.json', import.meta.url), 'utf8')) }]);
const networks = loadNetworks({ directory });
const { lat, lon } = networks.of('LTAG').spots.find(s => s.id === 6);
const AC = { id: 'a', objectId: 7, lat, lon, hdg: null, kt: 0, noseM: 7.5 };
const word = (end) => ({ isToTaxi: true, isHeld: false, mayCross: () => false, mayEnter: false, mayTakeOff: false, end, via: null, spot: null });

function kit() {
  const orders = [];
  const k = { said: null, orders };
  const hook = { of: () => k.said, drive: (_id, order) => orders.push(order), forget() {}, missionLoaded() {} };
  const mover = createMover({ networks, hook, wallClock: { now: () => 1000 }, log: { warn() {} } });
  k.move = (end) => { const seen = mover.move(AC, 'LTAG', word(end), []); return { seen, order: orders.at(-1) }; };
  return k;
}

test('a new way to the other end is not blamed for what was said of the last one', () => {
  const k = kit();
  const { order: { way: { key } } } = k.move('LTAG/23');
  k.said = { key, isSet: false, why: 'OTHER_END', alongM: 0 };
  assert.equal(k.move('LTAG/23').seen.why, 'OTHER_END');
  const next = k.move('LTAG/05');
  assert.notEqual(next.seen.why, 'OTHER_END');
  assert.notEqual(next.order.way.key, key);
  assert.ok(next.order.stopM > 0);
});

test('a place on the last way is not one on the new way', () => {
  const k = kit();
  const { order: { way: { key } } } = k.move('LTAG/23');
  k.said = { key, isSet: true, alongM: 900 };
  k.move('LTAG/23');
  const fresh = kit().move('LTAG/05').seen.leftM;
  assert.equal(k.move('LTAG/05').seen.leftM, fresh);
});

test('a way that does not fit is given up for good, not offered again every second', () => {
  const k = kit();
  const { order: { way: { key } } } = k.move('LTAG/05');
  k.said = { key, isSet: false, why: 'NO_ROOM', alongM: 0 };
  assert.equal(k.move('LTAG/05').order.way, undefined);
  k.said = { isSet: false, alongM: 0 };
  assert.equal(k.move('LTAG/05').order.way, undefined);
});
