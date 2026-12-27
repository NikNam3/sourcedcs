// What a fresh review of the tanker's pilot found (2026-12-27; ADR 0225 "After the review"): each was wrong once. In the air.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tankerKit, SHIP, MIN } from './helpers/tanker-kit.mjs';

const view = (k) => k.tankers.viewOf(SHIP).tankers[0];
const left = (k, id) => (k.window(id).startAt + 20 * MIN - k.t.now) / MIN;

test('nobody has checked in: it stays for the first half of the usual recovery; somebody has landed: home', async () => {
  const k = tankerKit().start();
  const { recovery } = await k.up({ inMin: 40 });
  await k.until(() => k.asked('home') === 1);
  assert.ok(Math.abs(left(k, recovery) - 10) < 1, `${left(k, recovery)} min left`);

  const o = tankerKit().start();
  const its = (await o.up({ inMin: 40 })).recovery;
  await o.until(() => o.window(its).state === 'OPEN');
  const jet = o.jet('405');
  o.commence(jet, 3);
  await o.min(1);
  assert.equal(o.asked('home'), 0);
  o.ok({ source: 'world', end: { subjectId: jet.id, reason: 'ABOARD' } });
  await o.sec(10);
  assert.equal(o.asked('home'), 1);
  assert.ok(left(o, its) > 15);
});

test('nobody is sent to one that goes home, and it is not given to the next recovery', async () => {
  const k = tankerKit().start();
  const { recovery } = await k.up({ inMin: 40 });
  k.tk().fuelKg = 1700;
  await k.until(() => k.asked('home') === 1, 5);
  const jet = k.jet('405');
  k.commence(jet, 30);
  await k.sec(3);
  assert.throws(() => k.type('CV_DEP', k.flightOf(jet), 'TKR MAULER61'), /TANKER_GOING_HOME/);
  k.plan('LAUNCH', 25);
  const next = k.plan('RECOVERY', 100);
  k.bridge('airPlan', 'cancel', { window: recovery });
  await k.min(2);
  assert.notEqual(k.its()?.facts.tanker.values.window, next);
  assert.equal(k.asked('spawn'), 2);
});

for (const reason of ['GONE', 'DIVERTED']) {
  test(`the jet it was sent beside is ${reason}: it is free again, and goes home with the recovery`, async () => {
    const k = tankerKit().start();
    await k.up({ inMin: 40 });
    await k.min(24);
    const jet = k.jet('405');
    k.commence(jet, 34);
    await k.sec(3);
    k.type('CV_DEP', k.flightOf(jet), 'HAWK MAULER61');
    await k.min(1);
    Object.assign(jet, { nm: null, isFar: reason === 'DIVERTED' });
    if (reason === 'GONE') k.gone(jet.unit); else k.ok({ source: 'controller', hat: 'CV_MARSHAL', sessionHats: ['CV_MARSHAL'], end: { subjectId: jet.id, reason } });
    await k.min(1);
    assert.equal(k.rel().state, 'ENDED');
    await k.until(() => k.asked('home') === 1, 60);
  });
}

test('he takes no heading and no speed; an altitude and a frequency he does', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  for (const words of ['H090', 'S250']) assert.throws(() => k.type('CV_DEP', k.flight().id, words), /PILOT_UNABLE/, words);
  k.type('CV_DEP', k.flight().id, '040');
});

test('a restart while a jet nobody knows is on the hose: no order either', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(4);
  const before = k.onSecond;
  k.onSecond = () => { before(); k.put(801, { ...k.tk(), lat: k.tk().lat + 0.0003 }); };
  k.tk().hose.add(801);
  k.tankers.refuel({ unit: 801, isOn: true });
  await k.sec(20);
  k.start();
  await k.min(3);
  assert.equal(k.sky.thrown, 0);
  assert.equal(view(k).phase, 'CLIMB', 'no way yet');
});

test('one whose record a controller dropped in the air comes home', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(2);
  k.ok({ source: 'controller', hat: 'CV_PRIFLY', sessionHats: ['CV_PRIFLY'], end: { subjectId: k.its().id, reason: 'DROPPED' } });
  k.start();
  await k.min(2);
  assert.equal(k.asked('home'), 1);
});
