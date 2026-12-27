// The recovery tanker in the air, in a fake DCS that flies it: circle, racetrack, hose, hawk (src/flight-runtime/ships/tanker/, ADR 0225).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tankerKit, SHIP, MIN } from './helpers/tanker-kit.mjs';

const require = createRequire(import.meta.url);
const { SHAPES } = require('../src/ship/tanker/pattern.js');

const off = (shape, q) => Math.min(...Array.from({ length: 400 }, (_, i) => { const p = SHAPES[shape].at(SHAPES[shape].nm * i / 400); return Math.hypot(p.aheadNm - q.aheadNm, p.rightNm - q.rightNm); }));
const worst = async (k, shape, min) => { let w = 0; await k.min(min, () => { w = Math.max(w, off(shape, k.fromShip())); }); return w; };
const view = (k, i = 0) => k.tankers.viewOf(SHIP).tankers[i];

test('it circles beside her with few orders, also while she is steered by hand and turns', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(6);
  const before = k.asked('route');
  assert.ok(await worst(k, 'CIRCLE', 20) < 0.6);
  assert.ok(k.asked('route') - before <= 4, `${k.asked('route') - before} orders`);
  k.bridge('shipOrder', 'take', { courseDeg: (k.her().headingDeg + 100) % 360, kt: 20 });
  await k.min(8);
  assert.ok(await worst(k, 'CIRCLE', 10) < 0.8, 'after her turn');
  assert.ok(k.asked('route') - before <= 12);
});

test('DEPARTURE\'s altitude is flown', async () => {
  const k = tankerKit().start();
  await k.up();
  await k.min(4);
  assert.ok(Math.abs(k.tk().altM - 762) < 5);
  k.type('CV_DEP', k.flight().id, '060');
  await k.min(4);
  assert.ok(Math.abs(k.tk().altM - 1829) < 5);
});

/** The tanker up and a jet of its own flight sent to it, near it from now on. */
async function sentJet(k) {
  const jet = k.jet('405');
  jet.isFar = true;
  k.ok({ source: 'world', subjectId: jet.id, fact: 'launch', kind: 'off', args: {} });
  await k.sec(3);
  k.type('CV_DEP', k.flightOf(jet), 'TKR MAULER61');
  return jet;
}
/** It flies behind the tanker, on the hose from DCS's event on. */
function plug(k, jet) {
  jet.isFar = false;
  jet.follows = true;
  const before = k.onSecond;
  k.onSecond = () => { before(); if (jet.follows && k.tk()) k.put(jet.unit, { ...k.tk(), lat: k.tk().lat + 0.0003, courseDeg: k.tk().courseDeg }); };
  k.tk().hose.add(jet.unit);
  k.tankers.refuel({ unit: jet.unit, isOn: true });
}

test('a jet is sent: the racetrack; on the hose no order at all; off: what it gave, and the circle again', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(5);
  const jet = await sentJet(k);
  assert.equal(k.rel().state, 'SENT');
  await k.min(9);
  assert.equal(view(k).phase, 'RACETRACK');
  assert.ok(await worst(k, 'RACETRACK', 10) < 0.6);
  plug(k, jet);
  await k.sec(3);
  assert.equal(k.rel().state, 'RECEIVING');
  const orders = k.asked('route') + k.asked('speed') + k.asked('home');
  const had = k.tk().fuelKg * 2.20462;
  k.bridge('shipOrder', 'take', { courseDeg: (k.her().headingDeg + 90) % 360, kt: 20 });
  await k.sec(60);
  k.tk().hose.clear();
  k.tankers.refuel({ unit: jet.unit, isOn: false });
  assert.equal(k.asked('route') + k.asked('speed') + k.asked('home'), orders);
  assert.equal(k.sky.thrown, 0);
  await k.sec(20);
  assert.equal(k.rel().state, 'ENDED');
  assert.ok(Math.abs(k.rel().values.gaveLb - (had - k.tk().fuelKg * 2.20462)) <= 200, `${k.rel().values.gaveLb}`);
  jet.follows = false;
  k.gone(jet.unit);
  await k.min(12);
  assert.equal(view(k).phase, 'CIRCLE');
});

test('a jet hooks up that nobody sent; one without a flight gets no record, and no order either', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(5);
  const jet = k.jet('406');
  jet.isFar = true;
  k.ok({ source: 'world', subjectId: jet.id, fact: 'launch', kind: 'off', args: {} });
  await k.sec(3);
  plug(k, jet);
  await k.sec(3);
  assert.equal(k.rel().state, 'RECEIVING');

  const o = tankerKit().start();
  await o.up({ inMin: 90 });
  await o.min(5);
  plug(o, { unit: 801 });
  await o.sec(3);
  assert.equal(o.rel(), null);
  const orders = o.asked('route');
  o.type('CV_DEP', o.flight().id, '060');
  await o.min(5);
  assert.equal(o.asked('route'), orders);
});

test('a restart while a jet is on the hose: still no order; and the end DCS never told is seen by the distance', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(5);
  const jet = await sentJet(k);
  await k.min(5);
  plug(k, jet);
  await k.sec(5);
  k.start();
  k.tk().hose.clear(); // it is full, and DCS does not say so
  const orders = k.asked('route');
  await k.min(4);
  assert.equal(k.asked('route'), orders);
  assert.equal(k.rel().state, 'RECEIVING');
  jet.follows = false;
  jet.isFar = true;
  await k.sec(40);
  assert.equal(k.rel().state, 'ENDED');
  assert.equal(k.rel().values.gaveLb, null, 'nobody knows what it gave');
  await k.min(2);
  assert.ok(k.asked('route') > orders);
});
