// Reads of a route: where she is to be, what an order may say, where the formation points (ADR 0228).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NOW, MIN, plan, windowOf, inMin, degBetween, nmBetween, poseAt } from './ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { aimAt, offTrack, axisAt, carryOn } = require('../src/ship/route-reads.js');
const { projectPos } = require('../src/geo.js');

const R = plan({ windows: [windowOf('W1', 'LAUNCH', 30, 15), windowOf('W2', 'RECOVERY', 50, 20), windowOf('W3', 'LAUNCH', 120, 15)], axisDeg: 200 });
const [LEG, NEXT] = R.legs;

test('nothing before the plan and after its end', () => {
  assert.equal(poseAt(R, NOW - 1), null);
  assert.equal(poseAt(R, R.segments.at(-1).toAt), null);
  assert.equal(aimAt(R, NOW - 1, NOW - 1), null);
});

test('while the deck is open an order says straight on, also beyond the end; after it the turn', () => {
  const beyond = LEG.closeAt + 3 * MIN;
  const asked = aimAt(R, LEG.closeAt - 1000, beyond);
  assert.equal(asked.courseDeg, LEG.courseDeg);
  assert.ok(Math.abs(nmBetween(poseAt(R, LEG.closeAt - 1), asked) - LEG.kt * 3 / 60) < 0.02);
  assert.ok(degBetween(poseAt(R, beyond).courseDeg, LEG.courseDeg) > 60, 'the route itself turns');
  assert.deepEqual(aimAt(R, LEG.closeAt, beyond), poseAt(R, beyond));
});

test('how far she is behind and beside her place', () => {
  const at = LEG.startAt + 10 * MIN;
  const p = poseAt(R, at);
  const [lat, lon] = projectPos(p.lat, p.lon, p.courseDeg + 180, 0.4 * 1852);
  const behind = offTrack(R, { lat, lon }, at);
  assert.ok(Math.abs(behind.behindNm - 0.4) < 0.01 && Math.abs(behind.rightNm) < 0.01, JSON.stringify(behind));
  const [lat2, lon2] = projectPos(p.lat, p.lon, p.courseDeg + 90, 0.3 * 1852);
  assert.ok(Math.abs(offTrack(R, { lat: lat2, lon: lon2 }, at).rightNm - 0.3) < 0.01);
  assert.equal(offTrack(R, null, at), null);
});

test('the formation goes round to the next course before the leg and stands still on it', () => {
  assert.equal(axisAt(R, NOW), 200);
  assert.ok(degBetween(axisAt(R, NOW + 10 * MIN), 200) > 10);
  for (let at = LEG.startAt; at < LEG.closeAt; at += 5 * MIN) assert.equal(axisAt(R, at), LEG.courseDeg);
  assert.ok(degBetween(axisAt(R, NEXT.startAt - 1000), NEXT.courseDeg) < 0.5);
  assert.ok(degBetween(axisAt(R, R.segments.at(-1).toAt), R.readyDeg) < 1e-6);
});

test('what the next plan is told', () => {
  assert.deepEqual(carryOn(null, NOW), { run: null, kept: null, axisDeg: null });
  const before = carryOn(R, LEG.startAt - MIN);
  assert.equal(before.run, null); assert.equal(before.kept, LEG);
  const on = carryOn(R, LEG.startAt + MIN);
  assert.equal(on.run, LEG); assert.equal(on.kept, null); assert.equal(on.axisDeg, LEG.courseDeg);
  assert.equal(carryOn(R, LEG.closeAt).kept, NEXT);
  assert.equal(inMin(LEG.closeAt), 70);
});
