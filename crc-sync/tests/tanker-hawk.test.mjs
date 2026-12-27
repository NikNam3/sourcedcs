// The hawk by the real pilot in a fake DCS that flies it (src/flight-runtime/ships/tanker/pilot.js, ADR 0225).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tankerKit, SHIP, MIN } from './helpers/tanker-kit.mjs';

const view = (k, i = 0) => k.tankers.viewOf(SHIP).tankers[i];

/** A jet at `nm` on its way down, the tanker told to hawk it. */
async function hawked(k, nm) {
  const jet = k.jet('405');
  k.commence(jet, nm);
  await k.sec(3);
  k.type('CV_DEP', k.flightOf(jet), 'HAWK MAULER61');
  return jet;
}

test('the hawk: at the jet\'s 2 o\'clock, a mile off and on its course, as it passes the deck; then the racetrack for it to join', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 40 });
  await k.min(28);
  const jet = await hawked(k, 34);
  assert.equal(k.rel().state, 'HAWKED');
  await k.sec(12);
  assert.equal(view(k).phase, 'HAWK');
  assert.ok(view(k).besideAt > k.t.now + 8 * MIN);
  await k.until(() => jet.nm <= 0, 14);
  const q = k.fromShip();
  assert.ok(Math.hypot(q.aheadNm - 0.5, q.rightNm - 0.87) < 0.35, `${q.aheadNm.toFixed(2)} ${q.rightNm.toFixed(2)}`);
  assert.ok(Math.abs(((k.tk().courseDeg - k.her().headingDeg) % 360 + 540) % 360 - 180) < 8);
  assert.equal(k.sky.asked.filter(a => a.what === 'route' && a.name === k.tk().name).length <= 14, true);
  jet.nm = null;
  k.gone(jet.unit);
  await k.min(1);
  const after = k.asked('route');
  await k.min(5);
  assert.ok(k.asked('route') - after <= 1, 'the jet joins on it: hardly an order');
});

test('the jet of a hawk goes back to the stack: the racetrack; it diverts: the circle', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 40 });
  await k.min(28);
  const jet = await hawked(k, 36);
  await k.min(1);
  assert.equal(view(k).phase, 'HAWK');
  k.as('CV_MARSHAL', jet.id, 'recovery', 'resume');
  await k.sec(15);
  assert.equal(view(k).phase, 'RACETRACK');
  k.type('CV_DEP', k.flightOf(jet), 'X TKR');
  await k.min(1);
  assert.equal(view(k).phase, 'CIRCLE');
});

test('a restart on the hawk: it still gets there', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 40 });
  await k.min(28);
  const jet = await hawked(k, 38);
  await k.min(2);
  k.start();
  await k.until(() => jet.nm <= 0, 14);
  const q = k.fromShip();
  assert.ok(Math.hypot(q.aheadNm - 0.5, q.rightNm - 0.87) < 0.6, `${q.aheadNm.toFixed(2)} ${q.rightNm.toFixed(2)}`);
});

