// The ways from one pose to another, and the one that arrives in time (ADR 0228).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { step } = require('../src/ship/track.js');
const { waysTo, transit } = require('../src/ship/ways.js');
const { planeAt } = require('../src/ship/plane.js');

let seed = 5;
const between = (a, b) => { seed = seed * 16807 % 2147483647; return a + (b - a) * seed / 2147483647; };
const pose = (span) => ({ x: between(-span, span), y: between(-span, span), h: between(0, 360) });
const sail = (from, parts) => parts.reduce((p, [kind, nm]) => step(p, kind, nm), from);
const minutes = (parts) => parts.reduce((sum, [, nm, kt]) => sum + nm / kt * 60, 0);
const isAt = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6 && Math.abs(Math.sin((a.h - b.h) * Math.PI / 360)) < 1e-6;
const everywhere = () => true;

test('a turn is 0.5 NM in radius', () => {
  const p = step({ x: 0, y: 0, h: 0 }, 'R', Math.PI * 0.5);
  assert.ok(isAt(p, { x: 1, y: 0, h: 180 }), JSON.stringify(p));
  assert.ok(isAt(step({ x: 0, y: 0, h: 0 }, 'L', Math.PI * 0.25), { x: -0.5, y: 0.5, h: 270 }));
});

test('every way ends on its place and heading', () => {
  for (let i = 0; i < 2000; i++) {
    const [a, b] = [pose(i % 2 ? 10 : 0.8), pose(i % 2 ? 10 : 0.8)];
    const ways = waysTo(a, b);
    assert.ok(ways.length >= 2);
    for (const w of ways) assert.ok(isAt(sail(a, w), b), JSON.stringify([a, b, w]));
  }
});

test('she arrives on the minute, or says how early or late, and never sails under steerage way', () => {
  for (let i = 0; i < 1000; i++) {
    const [a, b, avail] = [pose(10), pose(10), between(0, 120)];
    const t = transit(a, b, avail, everywhere);
    assert.ok(isAt(sail(a, t.parts), b));
    assert.ok(Math.abs(minutes(t.parts) + t.earlyMin - t.lateMin - avail) < 1e-6);
    assert.ok(t.parts.every(([, , kt]) => kt >= 5 && kt <= 30));
    assert.ok(t.earlyMin === 0 || t.lateMin === 0);
    assert.ok(t.earlyMin < 12.6, 'full circles take up the rest');
  }
});

test('a way that leaves her sea is not taken; from outside it only has to be water', () => {
  const west = (p) => p.x < 0.2;
  const [a, b] = [{ x: 0, y: 0, h: 0 }, { x: 0, y: -4, h: 180 }];
  const t = transit(a, b, 60, west);
  assert.equal(t.parts[0][0], 'L');
  assert.equal(transit(a, b, 60, () => false), null);
  assert.ok(transit(a, b, 60, () => false, { isWater: () => true }));
  assert.equal(transit(a, b, 60, () => false, { isWater: (p) => p.y > -3 }), null);
});

test('the plane goes both ways', () => {
  const plane = planeAt({ lat: 35, lon: 34.8 });
  const at = plane.toLatLon(plane.toXY({ lat: 34.2, lon: 35.9 }));
  assert.ok(Math.abs(at.lat - 34.2) < 1e-9 && Math.abs(at.lon - 35.9) < 1e-9);
});
