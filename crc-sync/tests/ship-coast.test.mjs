// The distance to the coast out of DCS's terrain heights (ADR 0221).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SEA, nmBetween } from './ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { createSea } = require('../src/ship/sea.js');
const { TerrainGrid } = require('../src/terrain-grid.js');

/** 41 by 41 samples a minute of latitude apart, sea but for what `heightOf` says. */
function grid(heightOf) {
  const [rows, cols] = [41, 41];
  const heights = Int16Array.from({ length: rows * cols }, (_, i) => heightOf(Math.floor(i / cols), i % cols));
  return new TerrainGrid({ latMin: 0, lonMin: 0, latStep: 1 / 60, lonStep: 1 / 60, rows, cols }, heights);
}
const near = (a, b, by) => assert.ok(a !== null && Math.abs(a - b) <= by, `${a} is not ${b}`);

test('land is 0, the sea has its distance to the nearest land', () => {
  const { coastNm } = createSea(grid((r, c) => (r === 20 && c === 20 ? 35 : 0)));
  assert.equal(coastNm(20 / 60, 20 / 60), 0);
  near(coastNm(20 / 60, 26 / 60), 6, 0.01);
  near(coastNm(23 / 60, 24 / 60), 5, 0.01);
});

test('land below the sea is land', () => assert.equal(createSea(grid((r) => (r < 10 ? -3 : 0))).coastNm(5 / 60, 20 / 60), 0));

test('null where the map ends nearer than the coast it shows, outside it, with no coast at all and with no grid', () => {
  const { coastNm } = createSea(grid((r, c) => (r === 20 && c === 20 ? 35 : 0)));
  assert.equal(coastNm(20 / 60, 38 / 60), null);
  assert.equal(coastNm(2, 2), null);
  assert.equal(coastNm(NaN, 0), null);
  assert.equal(createSea(grid(() => 0)).coastNm(20 / 60, 20 / 60), null);
  assert.equal(createSea(null).coastNm(35, 34), null);
});

test('the shipped map of Syria', () => {
  assert.equal(SEA.coastNm(34.875, 33.625), 0, 'Larnaca');
  assert.equal(SEA.coastNm(35.4, 35.95), 0, 'the ground by Latakia');
  near(SEA.coastNm(35.04, 34.82), nmBetween({ lat: 35.04, lon: 34.82 }, { lat: 34.985, lon: 34.075 }), 2); // Cape Greco
  assert.equal(SEA.coastNm(35, 29.3), null, 'the western edge of the map');
});

test('it is the nearest land there is, sample by sample', () => {
  const g = grid((r, c) => ((r * 7 + c * 13) % 97 === 0 ? 12 : 0));
  const { coastNm } = createSea(g);
  for (const [r, c] of [[20, 21], [15, 18], [25, 24], [18, 27]]) {
    let best = Infinity;
    for (let i = 0; i < 41; i++) for (let j = 0; j < 41; j++) if (g.heights[i * 41 + j]) best = Math.min(best, Math.hypot(i - r, j - c));
    near(coastNm(r / 60, c / 60), best, 0.01);
  }
});

test('the runtime\'s coast is the loaded map\'s: none before a load, and another one after the next', () => {
  const { createCoast } = createRequire(import.meta.url)('../src/flight-runtime/ships/coast.js');
  const gridOf = (landCol) => ({ header: { latMin: 34, lonMin: 34, latStep: 0.01, lonStep: 0.01, rows: 101, cols: 101 },
    heights: Int16Array.from({ length: 101 * 101 }, (_, i) => (i % 101 === landCol ? 50 : 0)) });
  const store = { grid: null };
  const coastNmAt = createCoast(store);
  assert.equal(coastNmAt(34.5, 34.5), null);
  store.grid = gridOf(60);
  assert.ok(Math.abs(coastNmAt(34.5, 34.5) - 4.95) < 0.05, `${coastNmAt(34.5, 34.5)}`);
  store.grid = gridOf(40);
  store.grid.heights[50 * 101 + 50] = 9;
  assert.equal(coastNmAt(34.5, 34.5), 0);
});
