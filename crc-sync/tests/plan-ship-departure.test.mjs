// A plan from a ship (V26-PLAN-PICKUPS §11 Q5, ADR 0191 §8): field 13 ZZZZ and field 18 DEP/ naming a ship (an aviation
// ship's hull number, a naval type crc-sync knows, or a ship unit of the running mission), and what that ship may be called (ADR 0222);
// anything else (ZZZZ with no DEP/, an unknown DEP/, a typo) is not a ship and goes to the catch-all.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createShipTest, depOf } = require('../src/flight-runtime/plans/ship-departure.js');

const navalTypes = JSON.parse(fs.readFileSync(new URL('../config/naval-types.json', import.meta.url), 'utf8'));
const fromShip = createShipTest({ navalTypes, missionShips: () => ['UNION', 'Naval-2-1'] });
const p = (depAerodrome, otherInfo) => ({ depAerodrome, otherInfo });

test('DEP/ is read up to the next field 18 indicator', () => {
  assert.equal(depOf('DEP/USS ABRAHAM LINCOLN DOF/261208 RMK/CASE I'), 'USS ABRAHAM LINCOLN');
  assert.equal(depOf('DOF/261208 DEP/CVN72'), 'CVN72');
  assert.equal(depOf('DOF/261208'), null);
  assert.equal(depOf(undefined), null);
});

test('ZZZZ and a hull number, a known naval type or name, or a mission ship: a ship', () => {
  for (const dep of ['CVN72', 'CVN-72', 'CVN 72', 'LHA-1', 'CV63', 'CVN_72', 'USS ABRAHAM LINCOLN', 'ABRAHAM LINCOLN',
    'TARAWA', 'STENNIS', 'UNION', 'NAVAL-2-1']) {
    assert.ok(fromShip(p('ZZZZ', `DEP/${dep} DOF/261208`)), dep);
  }
  assert.ok(fromShip(p('zzzz', 'dep/cvn72')), 'upper-cased as the SOT stores it');
});

test('not a ship: another field 13, ZZZZ without DEP/, an unknown DEP/', () => {
  assert.equal(fromShip(p('LTAG', 'DEP/CVN72')), null, 'field 13 names an aerodrome');
  assert.equal(fromShip(p('ZZZZ', 'DOF/261208')), null);
  assert.equal(fromShip(p('ZZZZ', 'DEP/KONYA FARM STRIP')), null);
  assert.equal(fromShip(p('ZZZZ', 'DEP/3712N03512E')), null);
  assert.equal(fromShip(p('ZZZZ', 'DEP/DDG51')), null, 'not an aviation ship');
  assert.equal(fromShip(null), null);
});

test('no naval types file: hull numbers and mission ships still answer', () => {
  const bare = createShipTest({ navalTypes: null, missionShips: () => [] });
  assert.deepEqual(bare(p('ZZZZ', 'DEP/CVN72')), { names: ['CVN72'] });
  assert.equal(bare(p('ZZZZ', 'DEP/USS ABRAHAM LINCOLN')), null);
});

test('what she may be called: the text, and the DCS types with that name', () => {
  const names = (dep) => fromShip(p('ZZZZ', `DEP/${dep}`)).names;
  assert.deepEqual(names('CVN-72'), ['CVN72']);
  assert.deepEqual(names('USS ABRAHAM LINCOLN'), ['USSABRAHAMLINCOLN', 'CVN72']);
  assert.deepEqual(names('ADMIRAL KUZNETSOV'), ['ADMIRALKUZNETSOV', 'KUZNECOW', 'CV11435'], 'two types have the name');
  assert.deepEqual(names('UNION'), ['UNION'], 'a mission unit: which ship it is, is not known');
});
