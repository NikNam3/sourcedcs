// The Lua that sends an aircraft of crc-sync's own back to its ship (src/flight-runtime/ships/flown/dcs-flown-lua.js, ADR 0225): the tanker no heavier than the wires take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tanker = require('../src/flight-runtime/ships/tanker/dcs-tanker-lua.js');
const rescue = require('../src/flight-runtime/ships/rescue/dcs-rescue-lua.js');
const { TANKER } = require('../src/ship/tanker/tuning.js');

const SLOT = { name: 'CRCTKR-CVN72-727', ship: 'Mother', side: '727', callsign: 'MAULER61', mhz: 311.5 };

test('a tanker with more fuel than it may land with is made again where it flies: the same one, with that much', () => {
  const lua = tanker.homeLua(SLOT);
  assert.match(lua, /u:inAir\(\) and u:getFuel\(\)\*max>1996 then/);
  assert.match(lua, /name="CRCTKR-CVN72-727",task="Refueling"/);
  assert.match(lua, /name="CRCTKR-CVN72-727-1",.*fuel=1996,.*callsign=\{\[1\]=1,\[2\]=6,\[3\]=1,name="Mauler61"\},onboard_num="727"/s);
  assert.match(lua, /"Land","Landing",id/);
  assert.ok(TANKER.trapLb > TANKER.homeLb, 'one that goes home for want of fuel is never made again');
});

test('the rescue helicopter only gets the order', () => {
  const lua = rescue.homeLua({ ...SLOT, name: 'CRCRSQ-CVN72-1' });
  assert.doesNotMatch(lua, /addGroup/);
  assert.match(lua, /"Land","Landing",id/);
});
