// One flight made (src/traffic/make-flight.js), for a field or over it, kept in its file, and the Lua that puts it into DCS on its field's side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dcsKit } from './helpers/dcs-kit.mjs';

const require = createRequire(import.meta.url);
const { createFlightMaker } = require('../src/traffic/make-flight.js');
const { createFleetFile } = require('../src/traffic/fleet-file.js');
const { spawnLua } = require('../src/traffic/dcs-lua.js');
const { FLYING } = require('../src/traffic/phase.js');

const WEST = 'CTR_WEST';
const FLIGHT = { callsign: 'RCH412', type: 'C17', military: true, level: 240, cruiseKt: 400, dcsType: 'C-17A', paint: 'usaf standard', fuelKg: 40000 };
const WAY = { fixes: ['WESTB', 'MIDAA'], start: { lat: 35, lon: 29 }, hdg: 90 };
const makerOf = (k) => createFlightMaker({ commands: k.flight.commands, fleet: k.fleet, hasField: (f) => f === 'QQQQ', canLand: ({ dcsType }) => dcsType === 'C-17A', log: k.log });

test('a strip cleared to the end of its way and its aircraft, for a field or over it', async () => {
  const k = dcsKit();
  const make = makerOf(k);
  const arrival = make(WEST, FLIGHT, { ...WAY, field: 'QQQQ' });
  const over = make(WEST, { ...FLIGHT, callsign: 'RCH413' }, WAY);
  assert.deepEqual([k.record(arrival).facts.lateral.values.route, k.record(arrival).facts.vertical.values.alt], [['WESTB', 'MIDAA'], 240]);
  await k.run(1);
  const [a, b] = createFleetFile({ env: k.env, log: k.log }).read();
  assert.deepEqual([a.flightId, a.field, a.step, b.flightId, b.field], [arrival, 'QQQQ', FLYING, over, null]);
});

test('a field nobody has, a type nobody told how to land, or a strip refused: no flight', () => {
  const k = dcsKit();
  const make = makerOf(k);
  assert.equal(make(WEST, FLIGHT, { ...WAY, field: 'QQQX' }), null);
  assert.equal(make(WEST, { ...FLIGHT, dcsType: 'A_320' }, { ...WAY, field: 'QQQQ' }), null);
  assert.equal(make(WEST, FLIGHT, { ...WAY, fixes: ['NOFIX'] }), null);
  assert.deepEqual([Object.values(k.flight.store.world().flights).filter(f => f.life.state === 'ACTIVE').length, k.trackStore.getAll().length], [0, 0]);
  assert.equal(k.logs.length, 3);
});

test('the file of before the arrivals is read; a step it does not know stops start-up', async () => {
  const k = dcsKit();
  makerOf(k)(WEST, FLIGHT, WAY);
  const file = createFleetFile({ env: k.env, log: k.log });
  const json = JSON.parse(fs.readFileSync(k.file, 'utf8'));
  const [{ field: _, step: __, stillS: ___, ...old }] = json.aircraft;
  const write = (ac) => fs.writeFileSync(k.file, JSON.stringify({ ...json, aircraft: [ac] }));
  write(old);
  assert.deepEqual([file.read()[0].field, file.read()[0].step], [null, FLYING]);
  for (const wrong of [{ field: '' }, { step: { ...FLYING, name: 'GLIDING' } }, { step: { name: 'RELEASED', end: null, forS: 0 } }, { step: { ...FLYING, more: 1 } }]) {
    write({ ...old, ...wrong });
    assert.throws(() => file.read(), /traffic-flights\.json/, JSON.stringify(wrong));
  }
});

test('in DCS it belongs to the side of its field, an overflight to nobody', () => {
  const d = { name: 'CRC-1', unitName: 'CRC-1-1', type: 'C-17A', paint: 'x', fuelKg: 1, gridHdg: 0, points: [{ lat: 1, lon: 1, altM: 1, kt: 1 }] };
  assert.match(spawnLua(d), /local land=82\n/);
  const lua = spawnLua({ ...d, landsAt: { lat: 37, lon: 35.5 } });
  assert.match(lua, /fieldAt\(\{lat=37\.000000,lon=35\.500000\}\)/);
  assert.match(lua, /countryOf\(base:getCoalition\(\)\)/);
  assert.doesNotMatch(lua, /land=82/);
});
