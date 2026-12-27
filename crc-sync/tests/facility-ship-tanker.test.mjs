// A ship's `tanker` in a facility file (src/facility/schema-ship-tanker.js, ADR 0225).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { tankerFile, carrierFile, twoShips, SHIP, TANKER } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { validateFacility } = require('../src/facility/schema.js');
const { createDirectory } = require('../src/facility/directory.js');
const { checkAcross } = require('../src/facility/checks.js');
const directory = (config) => createDirectory([{ config }]);

test('a file with it and one without', () => {
  assert.equal(validateFacility(tankerFile()), null);
  assert.deepEqual(directory(tankerFile()).tankerOf(SHIP), TANKER);
  assert.equal(directory(tankerFile()).tankersMax(SHIP), 2);
  assert.equal(directory(carrierFile()).tankerOf(SHIP), null);
  assert.equal(directory(carrierFile()).tankersMax(SHIP), 0);
  const [first, second] = TANKER.aircraft;
  assert.equal(validateFacility(tankerFile({ aircraft: [{ ...first, tacan: null }, second] })), null, 'one without a TACAN');
});

test('each thing that is wrong is named', () => {
  const [first, second] = TANKER.aircraft;
  const one = (more) => ({ aircraft: [{ ...first, ...more }, second] });
  for (const [more, why] of [
    [{ orders: 'yes' }, /orders/], [{ type: '' }, /type/], [{ speed: 1 }, /speed/], [{ aircraft: [] }, /aircraft/],
    [one({ side: '7 27' }), /side/], [one({ side: second.side }), /twice/], [one({ callsign: second.callsign }), /twice/], [one({ callsign: 'Mauler 6-1' }), /callsign/],
    [one({ mhz: 20 }), /mhz/], [one({ mhz: '311.5' }), /mhz/], [one({ tacan: { channel: 127, band: 'X', ident: 'TKR' } }), /channel/],
    [one({ tacan: { channel: 10, band: 'Z', ident: 'TKR' } }), /band/], [one({ tacan: { channel: 10, band: 'X', ident: 'tkr' } }), /ident/], [one({ colour: 'grey' }), /colour/],
  ]) assert.match(validateFacility(tankerFile(more)) ?? 'nothing', why, JSON.stringify(more));
});

test('no shipped facility file lets a tanker fly by itself', () => {
  const dir = path.join(import.meta.dirname, '../config');
  for (const f of fs.readdirSync(dir).filter(n => n.startsWith('efsp-facility-'))) {
    const { ships = {} } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.deepEqual(Object.values(ships).filter(s => s.tanker?.orders), [], f);
  }
});

test('a tanker callsign is one ship\'s only, over all files', () => {
  const [first, second] = twoShips();
  for (const file of [first, second]) for (const ship of Object.values(file.ships)) ship.tanker = structuredClone(TANKER);
  const clash = checkAcross([{ file: 'a.json', config: first }, { file: 'b.json', config: second }]);
  assert.match(clash.reason, /MAULER61/);
  assert.deepEqual(clash.files, ['a.json', 'b.json']);
});
