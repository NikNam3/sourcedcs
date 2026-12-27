// What a fresh review of the tanker's pilot found (2026-12-27; ADR 0225 "After the review"): each was wrong once. On deck and round its end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tankerKit, SHIP, MIN } from './helpers/tanker-kit.mjs';

const view = (k, i = 0) => k.tankers.viewOf(SHIP).tankers[i];
const missing = (k) => k.tankers.viewOf(SHIP).missing;
/** Standing on deck for a recovery in 60 minutes. */
async function onDeck() {
  const k = tankerKit().start();
  k.plan('LAUNCH', 29);
  const recovery = k.plan('RECOVERY', 60);
  await k.until(() => k.its() !== null, 3);
  return { k, recovery };
}

test('one that has done its job is not followed by another: a window for both, open for an hour', async () => {
  const k = tankerKit({ homeSec: 300 }).start();
  const both = k.plan('BOTH', 29, { minutes: 60 });
  await k.until(() => k.window(both).state === 'OPEN');
  k.launchOn();
  await k.until(() => k.asked('home') === 1);
  await k.until(() => k.tk()?.phase === 'LANDED', 30);
  await k.min(12);
  assert.equal(k.asked('spawn'), 1);
  assert.deepEqual(missing(k), [], 'and nothing is missing');
});

test('one that dies on deck: later again, each time later', async () => {
  const { k } = await onDeck();
  for (let i = 0; i < 20 * 60; i++) { await k.sec(1); for (const p of [k.tk(0), k.tk(1)]) if (p?.phase === 'DECK' && p.sec > 5) k.sky.planes.delete(p.name); }
  assert.ok(k.asked('spawn') <= 10, `${k.asked('spawn')} times`);
  assert.equal(missing(k)[0]?.why, 'LOST_ON_DECK');
});

test('a controller drops it on deck: it is taken away, and another comes', async () => {
  const { k } = await onDeck();
  k.ok({ source: 'controller', hat: 'CV_PRIFLY', sessionHats: ['CV_PRIFLY'], end: { subjectId: k.its().id, reason: 'DROPPED' } });
  await k.min(3);
  assert.equal(k.asked('remove'), 1);
  assert.ok(k.its(0) || k.its(1));
});

test('no answer from DCS: it is taken away before another is asked for', async () => {
  const k = tankerKit().start();
  k.sky.answers = false;
  k.plan('LAUNCH', 25);
  k.plan('RECOVERY', 60);
  await k.min(6);
  assert.equal(k.asked('spawn'), 1);
  k.sky.answers = true;
  await k.min(4);
  assert.equal(k.sky.planes.size, 1);
  assert.equal(k.tankers.viewOf(SHIP).missing.length, 0);
});

test('the link to DCS comes back while an order has no answer: the next orders go out', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(3);
  k.sky.answers = false;
  k.type('CV_DEP', k.flight().id, '060');
  const before = k.asked('route');
  await k.until(() => k.asked('route') > before, 4);
  k.orders.missionLoaded();
  k.clear();
  k.sky.answers = true;
  await k.min(12);
  assert.equal(Math.round(k.tk().altM / 0.3048 / 100), 60);
});
