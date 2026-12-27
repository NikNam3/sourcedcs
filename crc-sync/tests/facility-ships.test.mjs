// A facility file's `ships` (docs/superpowers/plans/2026-12-26-carrier-backend-1-ship-states.md, Task 2): what one file
// must say about a ship, one ship in one file, and what the directory answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { directoryOf } from './helpers/flight-store-kit.mjs';

const require = createRequire(import.meta.url);
const { validateFacility } = require('../src/facility/schema.js');
const { checkAcross } = require('../src/facility/checks.js');

const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `fixtures/facility-s2/efsp-facility-${name}.json`), 'utf8'));
const CARRIER = read('carrier');

test('the test ship validates, and beside the airfields', () => {
  assert.equal(validateFacility(CARRIER), null);
  assert.equal(checkAcross(['incirlik', 'center', 'carrier'].map(n => ({ file: n, config: read(n) }))), null);
});

test('her Positions have no sections and may still send, take and cover; a Position beside her may not', () => {
  assert.deepEqual([...new Set(Object.values(CARRIER.sections).map(s => s.length))], [0]);
  const c = structuredClone(CARRIER);
  c.ships.CVN72.positions = c.ships.CVN72.positions.filter(p => p !== 'CV_HANDLER');
  assert.match(validateFacility(c), /^consolidation: CV_HANDLER works no strips/);
});

test('the directory answers for her', () => {
  const d = directoryOf(['incirlik', 'carrier']);
  assert.deepEqual(d.shipIds(), ['CVN72']);
  assert.deepEqual(d.shipsOfFacility('CARRIER'), ['CVN72']);
  assert.deepEqual(d.shipsOfFacility('INCIRLIK'), []);
  assert.deepEqual(d.shipsOfFacility('NOWHERE'), []);
  assert.deepEqual(d.shipsOf('CV_PRIFLY'), ['CVN72']);
  assert.deepEqual(d.shipsOf('LC'), []);
  assert.deepEqual(d.catapultsOf('CVN72'), ['CVN72/CAT1', 'CVN72/CAT2', 'CVN72/CAT3', 'CVN72/CAT4']);
  assert.deepEqual(d.catapultsOf('CVN71'), []);
  assert.equal(d.shipOf('CVN72'), 'CVN72');
  assert.equal(d.shipOf('CVN72/CAT3'), 'CVN72');
  assert.equal(d.shipOf('CVN72/CAT9'), null);
  assert.equal(d.shipOf('LTAG/05'), null);
  assert.equal(d.isClearOfLandingArea('CVN72/CAT2'), true);
  assert.equal(d.isClearOfLandingArea('CVN72/CAT3'), false);
  assert.equal(d.isClearOfLandingArea('CVN72/CAT9'), null);
  assert.deepEqual(d.shipAreaOf('CVN72'), { radiusNm: 50, owners: ['CV_STRIKE'], within: ['FACSFAC'] });
  assert.equal(d.shipAreaOf('CVN71'), null);
  assert.equal(d.deckOf('CVN71'), null);
  assert.deepEqual([d.dcsTypeOf('CVN72'), d.dcsTypeOf('CVN71')], ['CVN_72', null]);
  d.deckOf('CVN72').landingAreaDeg = 1;
  assert.equal(d.deckOf('CVN72').landingAreaDeg, 9, 'a copy');
});

test('a ship without catapults', () => {
  const c = structuredClone(CARRIER);
  c.ships.CVN72.deck.catapults = {};
  assert.equal(validateFacility(c), null);
});

const ship = (c) => c.ships.CVN72;
const ROWS = [
  ['a bad id', (c) => { c.ships['cvn 72'] = ship(c); }, /^ships: "cvn 72" is not a ship id/],
  ['not an object', (c) => { c.ships = []; }, /^ships: must be an object/],
  ['an unknown key', (c) => { ship(c).hull = 72; }, /^ships\.CVN72: unknown key hull/],
  ['an unknown Position', (c) => { ship(c).positions = ['LC']; }, /^ships\.CVN72\.positions: names unknown Position LC/],
  ['no Position', (c) => { ship(c).positions = []; }, /^ships\.CVN72\.positions: must be a non-empty list/],
  ['an area with no size', (c) => { ship(c).area.radiusNm = 0; }, /^ships\.CVN72\.area\.radiusNm: /],
  ['an area of a stranger', (c) => { ship(c).area.owners = ['LC']; }, /^ships\.CVN72\.area\.owners: names unknown Position LC/],
  ['an area cut out of nothing', (c) => { ship(c).area.within = []; }, /^ships\.CVN72\.area\.within: /],
  ['no deck', (c) => { delete ship(c).deck; }, /^ships\.CVN72\.deck: /],
  ['a landing area across the deck', (c) => { ship(c).deck.landingAreaDeg = 95; }, /^ships\.CVN72\.deck\.landingAreaDeg: /],
  ['no DCS type', (c) => { delete ship(c).dcsType; }, /^ships\.CVN72\.dcsType: /],
  ['no shape', (c) => { delete ship(c).deck.shape; }, /^ships\.CVN72\.deck\.shape: /],
  ['a bow behind the stern', (c) => { ship(c).deck.shape.bowM = -200; }, /^ships\.CVN72\.deck\.shape\.bowM: /],
  ['a landing area with no width', (c) => { ship(c).deck.shape.landingArea.widthM = 0; }, /^ships\.CVN72\.deck\.shape\.landingArea\.widthM: /],
  ['an unknown key in the shape', (c) => { ship(c).deck.shape.wires = 3; }, /^ships\.CVN72\.deck\.shape: unknown key wires/],
  ['a catapult that is no number', (c) => { ship(c).deck.catapults.bow = { clearOfLandingArea: true }; }, /^ships\.CVN72\.deck\.catapults: "bow" is not a catapult's number/],
  ['a catapult that does not say it', (c) => { ship(c).deck.catapults['1'] = {}; }, /^ships\.CVN72\.deck\.catapults\.1\.clearOfLandingArea: must be true or false/],
];
for (const [name, change, want] of ROWS) {
  test(`refused: ${name}`, () => {
    const c = structuredClone(CARRIER);
    change(c);
    assert.match(validateFacility(c) ?? 'valid', want);
  });
}

test('one ship, one file, and never an airfield\'s name', () => {
  const other = structuredClone(CARRIER);
  Object.assign(other, { facility: 'OTHER', displayOrder: 10 });
  const renamed = JSON.parse(JSON.stringify(other).replaceAll('CV_BRIDGE', 'CV_BRIDGE_2').replaceAll(/CV_(PRIFLY|HANDLER|DEP|STRIKE|MARSHAL|APP_A|APP_B)"/g, 'CV_$1_2"'));
  assert.match(checkAcross([{ file: 'a', config: CARRIER }, { file: 'b', config: renamed }]).reason, /field or ship CVN72 is in both a and b/);
  const field = read('incirlik');
  field.fields.CVN72 = field.fields.LTAG;
  assert.match(checkAcross([{ file: 'a', config: CARRIER }, { file: 'b', config: field }]).reason, /field or ship CVN72 is in both/);
});
