// Escorts on their stations and the formation (state page S1, S2, S5, F3; src/ship/measured/formation.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipAt, offset } from './helpers/ship-sea.mjs';

const { stepEscort, formationOf, placeFrom } = createRequire(import.meta.url)('../src/ship/measured/formation.js');

test('in at 0.15 NM, out only at more than 0.3', () => {
  assert.equal(stepEscort(null, 0.2), 'MOVING');
  assert.equal(stepEscort('MOVING', 0.15), 'IN_STATION');
  assert.equal(stepEscort('IN_STATION', 0.3), 'IN_STATION');
  assert.equal(stepEscort('IN_STATION', 0.31), 'MOVING');
  assert.equal(stepEscort('IN_STATION', null), null, 'no station given');
});

test('FORMED when every ship that is not lost is on station; unknown with one unknown, or none', () => {
  assert.equal(formationOf(['IN_STATION', 'LOST', 'IN_STATION']), 'FORMED');
  assert.equal(formationOf(['IN_STATION', 'MOVING']), 'CHANGING');
  assert.equal(formationOf(['IN_STATION', null]), null);
  assert.equal(formationOf(['LOST']), null);
  assert.equal(formationOf([]), null);
});

test('where she is from the carrier: right of the bow, and how far', () => {
  const ship = shipAt({ headingDeg: 88 });
  const p = placeFrom(ship, offset(ship, 0, 3704));
  assert.deepEqual([Math.round(p.relativeDeg), Math.round(p.nm * 100) / 100], [90, 2]);
});
