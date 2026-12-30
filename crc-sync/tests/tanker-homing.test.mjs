// The recovery tanker's way home in Case II and III (docs/adr/0225): flown onto the final by crc-sync, handed over there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tankerKit, SHIP, MIN } from './helpers/tanker-kit.mjs';

const require = createRequire(import.meta.url);
const { homeWay, isOnFinal } = require('../src/ship/tanker/home.js');
const { TANKER } = require('../src/ship/tanker/tuning.js');
const { planeAt } = require('../src/ship/plane.js');
const { projectPos } = require('../src/geo.js');

const RAD = Math.PI / 180;
const HER = { lat: 35, lon: 34.8, courseDeg: 228 };
const frameAt = (at) => { const [lat, lon] = projectPos(HER.lat, HER.lon, HER.courseDeg, 12 * at / 3_600_000 * 1852); return { lat, lon, courseDeg: HER.courseDeg }; };
const from = (aheadNm, rightNm, courseDeg) => {
  const [s, c] = [Math.sin(HER.courseDeg * RAD), Math.cos(HER.courseDeg * RAD)];
  return { ...planeAt(HER).toLatLon({ x: aheadNm * s + rightNm * c, y: aheadNm * c - rightNm * s }), courseDeg };
};
const along = (a, b) => { const { x, y } = planeAt(a).toXY(b); return { deg: (Math.atan2(x, y) / RAD + 360) % 360, nm: Math.hypot(x, y) }; };

for (const [name, place] of [['overhead', from(0, 0, 228)], ['downwind', from(0, -5, 48)], ['crosswind', from(2.5, -2.5, 138)], ['astern of her', from(-3, -2, 300)]]) {
  test(`the way home from ${name}: onto the angled deck's final, 10 NM astern of where she is by then`, () => {
    const way = homeWay({ from: place, now: 0, frameAt, deckDeg: 9 });
    const goal = way.points[way.goal];
    const { deg, nm } = along(goal, frameAt(goal.at));
    assert.ok(Math.abs(nm - TANKER.final.fromNm) < 0.3, `${nm} NM`);
    assert.ok(Math.abs(deg - 219) < 2, `${deg} degrees`);
    assert.ok(goal.at < 8 * MIN);
    const end = way.points.at(-1);
    const last = along(end, frameAt(end.at));
    assert.ok(last.nm < TANKER.final.handNm - 1 && Math.abs(last.deg - 219) < 2, `it goes on down the final: ${last.nm} NM, ${last.deg} degrees`);
  });
}

test('on the final is astern, in line and pointing at her', () => {
  const at = (nm, deg, courseDeg) => { const [lat, lon] = projectPos(HER.lat, HER.lon, deg, nm * 1852); return isOnFinal({ place: { lat, lon, courseDeg }, frame: HER, deckDeg: 9 }); };
  assert.equal(at(8, 39, 219), true);
  assert.equal(at(12, 39, 219), false, 'too far out');
  assert.equal(at(5, 39, 219), false, 'inside the gate');
  assert.equal(at(8, 39, 39), false, 'outbound');
  assert.equal(at(8, 60, 219), false, 'beside it');
  assert.equal(at(8, 219, 219), false, 'ahead of her');
});

async function sentHome(recoveryCase, more = {}) {
  const k = tankerKit().start();
  Object.assign(k.sky, { recoveryCase, ...more });
  await k.up({ inMin: 40 });
  k.tk().fuelKg = 1700;
  await k.until(() => k.its().facts.recovery.state === 'COMMENCED', 5);
  return k;
}

test('Case I: DCS brings it home, and nothing is set', async () => {
  const k = await sentHome(1);
  assert.equal(k.asked('home'), 1);
  await k.min(1);
  assert.equal(k.asked('approach'), 0);
});

for (const recoveryCase of [2, 3]) {
  test(`Case ${recoveryCase}: crc-sync flies it onto the final at 1,200 ft; DCS has the order there, once, and the approach with it`, async () => {
    const k = await sentHome(recoveryCase);
    assert.equal(k.asked('home'), 0, 'not yet');
    await k.until(() => k.asked('home') === 1, 12);
    const { aheadNm } = k.fromShip();
    assert.ok(aheadNm < -6 && aheadNm > -9.5, `${aheadNm} NM`);
    assert.ok(Math.abs(k.tk().altM - 1200 * 0.3048) < 30, `${k.tk().altM} m`);
    await k.min(1);
    assert.equal(k.asked('home'), 1);
    assert.deepEqual(k.sky.asked.filter(a => a.what === 'approach').map(({ angels, nm }) => ({ angels, nm })), [{ angels: 1.2, nm: 6 }]);
    await k.until(() => k.its() === null || k.its().life.state === 'ENDED', 25);
  });
}

test('in every Case the hook holds it on the line to her wires, on the numbers of the facility file', async () => {
  for (const recoveryCase of [1, 3]) {
    const k = await sentHome(recoveryCase);
    await k.until(() => k.asked('home') === 1, 12);
    await k.sec(10);
    const orders = k.sky.asked.filter(a => a.what === 'final').map(({ order: { line, touchF, upM, slope } }) => ({ line, touchF, upM, slope }));
    assert.deepEqual(orders, [{ line: { f: -45, r: -10.5, deg: 9 }, touchF: -88, upM: 22, slope: 0.0625 }], `Case ${recoveryCase}`);
  }
});

test('an older hook does not know the line: it lands as DCS does', async () => {
  const k = await sentHome(1, { knowsFinal: false });
  await k.sec(10);
  assert.equal(k.asked('home'), 1);
  assert.equal(k.asked('final'), 0);
});

test('after a restart: her DCS id is known only from the answer to the order, and the approach is set all the same', async () => {
  const k = tankerKit().start();
  k.sky.recoveryCase = 3;
  await k.up({ inMin: 40 });
  k.as('CV_PRIFLY', SHIP, 'flyingCase', 'recovery', { case: 3 });
  k.start();
  await k.min(1);
  k.tk().fuelKg = 1700;
  await k.until(() => k.asked('home') === 1, 15);
  await k.sec(10);
  assert.equal(k.asked('approach'), 1);
});

test('two of them: the second stays in its pattern until DCS has the first', async () => {
  const k = tankerKit().start();
  k.sky.recoveryCase = 3;
  await k.up({ inMin: 40, tankers: 2 });
  await k.until(() => k.its(1)?.facts.tanker.state === 'SWEET', 20);
  const [lat, lon] = projectPos(k.tk(1).lat, k.tk(1).lon, 90, 3 * 1852); // both left from one place: on each other's hose
  Object.assign(k.tk(1), { lat, lon });
  for (const i of [0, 1]) k.tk(i).fuelKg = 1700;
  const isComing = (i) => k.its(i)?.facts.recovery.state === 'COMMENCED';
  await k.until(() => isComing(0) || isComing(1), 5);
  await k.sec(30);
  assert.equal([0, 1].filter(isComing).length, 1);
  await k.until(() => k.asked('home') === 1, 14);
  await k.until(() => k.asked('home') === 2, 14);
  const [first, second] = k.sky.asked.filter(a => a.what === 'home').map(a => a.name);
  assert.notEqual(first, second);
});

test('a bolter in Case III is flown round again, and handed over a second time; in Case I DCS keeps it', async () => {
  for (const [recoveryCase, homes] of [[3, 2], [1, 1]]) {
    const k = await sentHome(recoveryCase);
    await k.until(() => k.asked('home') === 1, 12);
    await k.min(1);
    const f = k.her().headingDeg * RAD;
    const place = planeAt(k.her()).toLatLon({ x: 1.6 * Math.sin(f), y: 1.6 * Math.cos(f) });
    Object.assign(k.tk(), place, { phase: 'AIR', way: [], courseDeg: k.her().headingDeg, altM: 200 });
    await k.min(recoveryCase === 3 ? 9 : 2);
    assert.equal(k.asked('home'), homes, `Case ${recoveryCase}`);
    assert.equal(k.asked('approach'), recoveryCase === 3 ? 2 : 0);
  }
});

test('the controllers fly Case III while DCS has Case I: onto the final all the same, and no approach to set', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 40 });
  k.as('CV_PRIFLY', SHIP, 'flyingCase', 'recovery', { case: 3 });
  k.tk().fuelKg = 1700;
  await k.until(() => k.asked('route') >= 2 && k.its().facts.recovery.state === 'COMMENCED', 5);
  assert.equal(k.asked('home'), 0);
  await k.until(() => k.asked('home') === 1, 12);
  await k.min(1);
  assert.equal(k.asked('approach'), 0);
});

test('a hook that cannot do it: DCS brings it home its own way', async () => {
  const k = await sentHome(3, { knowsApproach: false });
  assert.equal(k.asked('home'), 1);
  assert.equal(k.asked('approach'), 0);
  assert.ok(k.ships.motionOf(SHIP));
});
