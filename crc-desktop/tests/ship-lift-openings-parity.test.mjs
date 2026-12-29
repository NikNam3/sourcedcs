/* The elevators FLIGHT DECK draws are the openings crc-sync keeps aircraft clear of (ADR 0235): two packages, one set of numbers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { LIFTS } from '../app/public/js/panels/ship/deck/deck-paint-nimitz.js';

const { elevators } = createRequire(import.meta.url)('../../crc-sync/src/flight/ship/deck/plans/nimitz.js');

test('the elevators are drawn as the rules have them', () => {
  assert.equal(LIFTS.length, Object.keys(elevators).length);
  // where the edge of the deck cuts the drawing the rules close the outline with a corner of their own
  for (const [i, drawn] of LIFTS.entries()) assert.deepEqual(elevators[i + 1].opening.slice(0, drawn.length), drawn, `elevator ${i + 1}`);
});
