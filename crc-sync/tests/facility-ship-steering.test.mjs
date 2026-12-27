// A ship's `steering` in a facility file (src/facility/schema-ship-steering.js, ADR 0224).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { steeredFile, carrierFile, SHIP, STEERING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { validateFacility } = require('../src/facility/schema.js');
const { createDirectory } = require('../src/facility/directory.js');
const directory = (config) => createDirectory([{ config }]);

test('a file with it, one without, and a ship alone', () => {
  assert.equal(validateFacility(steeredFile()), null);
  assert.deepEqual(directory(steeredFile()).steeringOf(SHIP), STEERING);
  assert.equal(directory(carrierFile()).steeringOf(SHIP), null);
  assert.equal(directory(steeredFile()).steeringOf('CVN71'), null);
  assert.equal(validateFacility(steeredFile({ escorts: {}, formations: { ALONE: {} }, southLat: null })), null);
});

test('each thing that is wrong is named', () => {
  const OPS = STEERING.formations.OPS;
  for (const [more, why] of [
    [{ orders: 'yes' }, /orders/], [{ middle: { lat: 95, lon: 3 } }, /middle/], [{ southLat: '34' }, /southLat/], [{ speed: 1 }, /speed/], [{ planeGuard: [165, 0.1] }, /planeGuard/],
    [{ escorts: { ...STEERING.escorts, DDG2: 'Escort DDG 1' } }, /named twice/], [{ escorts: { 'ddg 1': 'x' } }, /short name/], [{ escorts: { ...STEERING.escorts, DDG3: 'x' } }, /every escort/],
    [{ formations: {} }, /non-empty/], [{ formations: { ops: OPS } }, /name/], [{ formations: { OPS: { ...OPS, DDG1: [147, 0.5] } } }, /OPS: DDG1/], [{ formations: { OPS: { ...OPS, DDG1: [180, 5.5] } } }, /less than 1 NM/],
  ]) assert.match(validateFacility(steeredFile(more)) ?? 'nothing', why, JSON.stringify(more));
  const noArea = steeredFile();
  delete noArea.ships[SHIP].area;
  assert.match(validateFacility(noArea), /needs the ship's area/);
});

test('no shipped facility file orders a ship or flies a tanker by itself', () => {
  const dir = path.join(import.meta.dirname, '../config');
  for (const f of fs.readdirSync(dir).filter(n => n.startsWith('efsp-facility-'))) {
    const { ships = {} } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const s of Object.values(ships)) assert.deepEqual([s.steering?.orders ?? false, s.tanker?.orders ?? false], [false, false], f);
  }
});
