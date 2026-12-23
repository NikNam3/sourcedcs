/* The published points on the map (crc-sync docs/adr/0193): what the frame holds as GeoJSON, and a mission's points once per
   name. Invented names and places. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { oncePerName, publishedPoints, publishedPointsGeoJson, setPublishedPoints } from '../app/public/js/published-points.js';

const QQAAA = { name: 'QQAAA', lat: 37.5, lon: 35.25, boundary: true };

test('the points of the last frame are kept; none before the first', () => {
  assert.deepEqual(publishedPoints(), []);
  setPublishedPoints([QQAAA]);
  assert.deepEqual(publishedPoints(), [QQAAA]);
  setPublishedPoints([]);
  assert.deepEqual(publishedPoints(), []);
});

test('a feature carries its name, whether it is on a boundary, and what kind of navaid it is', () => {
  assert.deepEqual(publishedPointsGeoJson([QQAAA, { name: 'QQB', lat: 36, lon: 34, boundary: false, navaid: 'VOR/DME' }]), { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [35.25, 37.5] }, properties: { name: 'QQAAA', boundary: true, navaid: '' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [34, 36] }, properties: { name: 'QQB', boundary: false, navaid: 'VOR/DME', tip: 'QQB VOR/DME' } },
  ] });
});

test('the two coalitions\' copies of a point are one; same-named points more than 1 NM apart are both kept', () => {
  const at = (name, nm, coalition) => ({ name, lat: 37 + nm / 60, lon: 35, coalition });
  assert.deepEqual(oncePerName([at('MANAZ', 0, 2), at('manaz', 0.5, 3), at('MANAZ', 1.2, 3), at('KEMER', 0, 2)]),
    [at('MANAZ', 0, 2), at('MANAZ', 1.2, 3), at('KEMER', 0, 2)]);
  const nameless = [{ lat: 37, lon: 35 }, { name: '', lat: 37, lon: 35 }];
  assert.deepEqual(oncePerName(nameless), nameless, 'no name is no copy');
});
