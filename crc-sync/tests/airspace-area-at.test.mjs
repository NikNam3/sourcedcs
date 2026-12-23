// Whose airspace a point is in, with many areas side by side: the answer as before, asked of few outlines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { areaAt } = createRequire(import.meta.url)('../src/airspace/geometry/jurisdiction.js');
const area = (airspaceId, geometry, more = {}) => ({ airspaceId, kind: 'JURISDICTION', floor: null, ceiling: null, excludes: [], geometry, ...more });
const square = (s, w, size = 1) => [[s, w], [s, w + size], [s + size, w + size], [s + size, w]];

test('of sixty squares side by side only the ones round the point have their outline read', () => {
  const read = new Set();
  const areas = Array.from({ length: 60 }, (_, i) => {
    const points = square(30 + Math.floor(i / 10), 30 + (i % 10));
    return area(`Q-${String(i).padStart(2, '0')}`, { source: 'POLYGON', get points() { read.add(i); return points; } });
  });
  assert.equal(areaAt(areas, { lat: 32.5, lon: 34.5, altFt: 1000 }, 0).airspaceId, 'Q-24');
  read.clear();
  assert.equal(areaAt(areas, { lat: 33.5, lon: 35.5, altFt: 1000 }, 0).airspaceId, 'Q-35');
  assert.ok(read.size <= 4, `${read.size} outlines read`);
  read.clear();
  assert.equal(areaAt(areas, { lat: 50, lon: 35.5, altFt: 1000 }, 0), null);
  assert.equal(read.size, 0);
});

test('a circle, an edge, a corner and a cut-out area answer as before', () => {
  const tower = area('TOWER', { source: 'CIRCLE', centre: { lat: 35, lon: 33 }, radiusNm: 30, cut: null });
  const west = area('WEST', { source: 'POLYGON', points: square(34, 32) }, { excludes: ['TOWER'] });
  const east = area('EAST', { source: 'POLYGON', points: square(34, 33) }, { excludes: ['TOWER'] });
  const at = (lat, lon) => areaAt([west, east, tower], { lat, lon, altFt: 1000 }, 0)?.airspaceId ?? null;
  assert.equal(at(35.49, 33), 'TOWER', 'just inside the circle\'s north');
  assert.equal(at(35.51, 33), null);
  assert.equal(at(35, 33.6), 'TOWER', 'its east: a degree of longitude is shorter');
  assert.equal(at(35, 33.62), 'EAST');
  assert.equal(at(34.1, 33), 'EAST', 'the edge two areas share: the first by id');
  assert.equal(at(34, 32), 'WEST', 'a corner');
  assert.equal(at(34.9, 32.9), 'TOWER', 'what WEST excludes');
});
