/* The outlines the map draws (airspace-shapes.js), held to what crc-sync calls inside (src/airspace/geometry/containment.js). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ringOf, corridorRing } from '../app/public/js/airspace-shapes.js';
import { AREAS, IR107 } from '../../crc-sync/tests/helpers/airspaces.mjs';

const { insideOutline, legsHolding } = createRequire(import.meta.url)('../../crc-sync/src/airspace/geometry/containment.js');
const towards = (p, c, f) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f];
const middle = (ring) => [0, 1].map(i => ring.reduce((s, p) => s + p[i], 0) / ring.length);

test('a ring lies on the edge the server judges by: just inside is in, just outside is out', () => {
  const cut = { source: 'CIRCLE', centre: { lat: 37, lon: 35.43 }, radiusNm: 5, cut: { from: [36.9, 35.4], to: [37.1, 35.4] } };
  for (const g of [...AREAS.map(a => a.geometry).filter(Boolean), cut]) {
    const ring = ringOf(g);
    const c = middle(ring);
    for (const p of ring) {
      assert.equal(insideOutline(g, towards(p, c, 0.98)), true, g.source);
      assert.equal(insideOutline(g, towards(p, c, 1.02)), false, g.source);
    }
  }
});

test('a cut takes the part left of its line away', () => {
  const whole = { source: 'CIRCLE', centre: { lat: 37, lon: 35 }, radiusNm: 5, cut: null };
  const half = ringOf({ ...whole, cut: { from: [36.9, 35], to: [37.1, 35] } });
  assert.ok(half.every(p => p[1] >= 35 - 1e-9));
  assert.ok(Math.max(...half.map(p => p[1])) > 35.09);
});

test('no shape, no ring', () => {
  for (const g of [null, undefined, { source: 'POLYGON', points: [[1, 1], [2, 2]] }, { source: 'OTHER' }]) assert.equal(ringOf(g), null);
  assert.equal(corridorRing([{ lat: 1, lon: 1 }], 4), null);
});

test('a corridor is as wide as each leg says, round caps and joins included', () => {
  const ring = corridorRing(IR107.legs.map(l => ({ lat: l.fix.lat, lon: l.fix.lon, widthNm: l.widthNm })), IR107.defaultWidthNm);
  assert.ok(ring.length > 8);
  const wider = { ...IR107, defaultWidthNm: IR107.defaultWidthNm * 1.05, legs: IR107.legs.map(l => ({ ...l, widthNm: l.widthNm && l.widthNm * 1.05 })) };
  for (const p of ring) assert.ok(legsHolding(wider, p).length > 0, `${p} lies off the route`);
  for (const l of IR107.legs) {
    const at = [l.fix.lat, l.fix.lon];
    assert.ok(insideOutline({ source: 'POLYGON', points: ring }, at), `${l.fix.name} lies in it`);
  }
});
