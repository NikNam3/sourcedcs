/* Ctrl+Tab over the maps stacked in one group (maps/next-map.js). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextMap } from '../app/public/js/maps/next-map.js';

const group = (active, ...ids) => { const panels = ids.map(id => ({ id })); return { panels, activePanel: panels.find(p => p.id === active) }; };
const next = (groups, used, by = 1) => nextMap(groups, used, by)?.id ?? null;

test('the next map of the stack last worked on, round and round, and back', () => {
  const groups = [group('map', 'map', 'map-2'), group('map-3', 'map-3', 'map-4', 'map-5')];
  assert.equal(next(groups, 'map-3'), 'map-4');
  assert.equal(next([groups[0], group('map-5', 'map-3', 'map-4', 'map-5')], 'map-4'), 'map-3', 'the one used is behind: from the one in front');
  assert.equal(next(groups, 'map-3', -1), 'map-5');
});

test('a map that stands alone: the first stack; no stack: nothing', () => {
  assert.equal(next([group('map', 'map'), group('map-2', 'map-2', 'map-3')], 'map'), 'map-3');
  assert.equal(next([group('map', 'map'), group('strips', 'strips', 'map-2')], 'map'), null);
});

test('other tabs of the group are passed over; from one of them, back to the map', () => {
  assert.equal(next([group('map', 'map', 'par', 'map-2')], 'map'), 'map-2');
  assert.equal(next([group('par', 'map', 'par', 'map-2')], 'map-2'), 'map-2');
});
