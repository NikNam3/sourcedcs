// A ship's `rescueHelicopter` in a facility file (src/facility/schema-ship-rescue.js, ADR 0230).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { rescueFile, tankerFile, carrierFile, SHIP, RESCUE } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { validateFacility } = require('../src/facility/schema.js');
const { createDirectory } = require('../src/facility/directory.js');
const { checkAcross } = require('../src/facility/checks.js');
const directory = (config) => createDirectory([{ config }]);

test('a file with it and one without', () => {
  assert.equal(validateFacility(rescueFile()), null);
  assert.deepEqual(directory(rescueFile()).rescueOf(SHIP), RESCUE);
  assert.equal(directory(carrierFile()).rescueOf(SHIP), null);
});

test('each thing that is wrong is named', () => {
  for (const [more, why] of [[{ orders: 1 }, /orders/], [{ type: 'SH-60B\n' }, /type/], [{ side: '61' }, /side/], [{ callsign: 'Angel 5-1' }, /callsign/], [{ mhz: 30 }, /mhz/], [{ tacan: null }, /tacan/]]) {
    assert.match(validateFacility(rescueFile(more)) ?? 'nothing', why, JSON.stringify(more));
  }
  assert.match(validateFacility(rescueFile({}, carrierFile())), /deckPlan/, 'nobody knows where it is to stand');
});

test('no shipped facility file lets it fly by itself, and its callsign is no tanker\'s', () => {
  const dir = path.join(import.meta.dirname, '../config');
  for (const f of fs.readdirSync(dir).filter(n => n.startsWith('efsp-facility-'))) {
    const { ships = {} } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.deepEqual(Object.values(ships).filter(s => s.rescueHelicopter?.orders), [], f);
  }
  assert.match(checkAcross([{ file: 'a.json', config: tankerFile({}, rescueFile({ callsign: 'MAULER61' })) }]).reason, /MAULER61/);
});
